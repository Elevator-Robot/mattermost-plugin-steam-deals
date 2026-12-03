package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/mattermost/mattermost/server/public/plugin"
	"golang.org/x/net/html"
)

type Deal struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	URL      string `json:"url"`
	Image    string `json:"image"`
	Price    int    `json:"price"`
	Original string `json:"original"`
	Discount int    `json:"discount"`
	Rating   int    `json:"rating"`
	Reviews  int    `json:"reviews"`
}
type Page struct {
	Deals   []Deal `json:"deals"`
	Next    int    `json:"next"`
	Total   int    `json:"total"`
	Checked string `json:"checked"`
}
type cached struct {
	page    Page
	expires time.Time
}
type Plugin struct {
	plugin.MattermostPlugin
	mu        sync.Mutex
	cache     map[string]cached
	lastFetch time.Time
}

var client = &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
var digits = regexp.MustCompile(`^[0-9]+$`)
var reviews = regexp.MustCompile(`([0-9]+)% of the ([0-9,]+) user reviews`)
var tags = map[string]string{"action": "19", "adventure": "21", "rpg": "122", "strategy": "9", "simulation": "599", "indie": "492", "casual": "597", "racing": "699", "sports": "701", "puzzle": "1664", "horror": "1667", "survival": "1662"}
var features = map[string]string{"coop": "1685", "multiplayer": "3859", "singleplayer": "4182"}
var sorts = map[string]string{"relevance": "", "price": "Price_ASC", "reviews": "Reviews_DESC", "released": "Released_DESC"}

func attr(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}
func hasClass(n *html.Node, c string) bool {
	return strings.Contains(" "+attr(n, "class")+" ", " "+c+" ")
}
func text(n *html.Node) string {
	if n.Type == html.TextNode {
		return n.Data
	}
	var b strings.Builder
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		b.WriteString(text(c))
	}
	return strings.TrimSpace(b.String())
}
func walk(n *html.Node, f func(*html.Node)) {
	f(n)
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		walk(c, f)
	}
}

func parse(raw string) ([]Deal, int, error) {
	doc, err := html.Parse(strings.NewReader(raw))
	if err != nil {
		return nil, 0, err
	}
	out := []Deal{}
	rows := 0
	walk(doc, func(n *html.Node) {
		if n.Data != "a" || !hasClass(n, "search_result_row") {
			return
		}
		rows++
		id := attr(n, "data-ds-appid")
		if !digits.MatchString(id) || attr(n, "data-ds-itemkey") != "App_"+id {
			return
		}
		d := Deal{ID: id, URL: "https://store.steampowered.com/app/" + id + "/?cc=us", Rating: -1, Price: -1}
		walk(n, func(c *html.Node) {
			if hasClass(c, "title") {
				d.Title = text(c)
			}
			if c.Data == "img" {
				u, e := url.Parse(attr(c, "src"))
				if e == nil && u.Scheme == "https" && (u.Hostname() == "steamcdn-a.akamaihd.net" || strings.HasSuffix(u.Hostname(), ".steamstatic.com")) {
					d.Image = u.String()
				}
			}
			if hasClass(c, "discount_block") {
				if p, e := strconv.Atoi(attr(c, "data-price-final")); e == nil {
					d.Price = p
				}
				d.Discount, _ = strconv.Atoi(attr(c, "data-discount"))
			}
			if hasClass(c, "discount_original_price") {
				d.Original = text(c)
			}
			if hasClass(c, "search_review_summary") {
				m := reviews.FindStringSubmatch(attr(c, "data-tooltip-html"))
				if len(m) == 3 {
					d.Rating, _ = strconv.Atoi(m[1])
					d.Reviews, _ = strconv.Atoi(strings.ReplaceAll(m[2], ",", ""))
				}
			}
		})
		if d.Title != "" && d.Price >= 0 && d.Discount > 0 {
			out = append(out, d)
		}
	})
	return out, rows, nil
}

func number(q url.Values, key string, fallback, max int) (int, error) {
	if q.Get(key) == "" {
		return fallback, nil
	}
	v, e := strconv.Atoi(q.Get(key))
	if e != nil || v < 0 || v > max {
		return 0, fmt.Errorf("invalid %s", key)
	}
	return v, nil
}

func (p *Plugin) page(q url.Values) (Page, error) {
	// Serialized upstream fetches and a bounded cache keep Steam traffic modest.
	p.mu.Lock()
	defer p.mu.Unlock()
	key := q.Encode()
	if hit, ok := p.cache[key]; ok && time.Now().Before(hit.expires) {
		return hit.page, nil
	}
	if time.Since(p.lastFetch) < time.Second {
		return Page{}, fmt.Errorf("busy")
	}
	p.lastFetch = time.Now()
	u := "https://store.steampowered.com/search/results/?" + key
	req, _ := http.NewRequest("GET", u, nil)
	req.Header.Set("User-Agent", "MattermostSteamDeals/0.1 (+https://github.com/Elevator-Robot/mattermost-plugin-steam-deals)")
	r, err := client.Do(req)
	if err != nil {
		return Page{}, fmt.Errorf("upstream unavailable")
	}
	defer r.Body.Close()
	if r.StatusCode != http.StatusOK {
		return Page{}, fmt.Errorf("upstream status %d", r.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, 2_000_001))
	if err != nil || len(b) > 2_000_000 {
		return Page{}, fmt.Errorf("invalid upstream response")
	}
	var payload struct {
		Success int    `json:"success"`
		HTML    string `json:"results_html"`
		Total   int    `json:"total_count"`
	}
	if json.Unmarshal(b, &payload) != nil || payload.Success != 1 {
		return Page{}, fmt.Errorf("invalid upstream JSON")
	}
	deals, rows, err := parse(payload.HTML)
	if err != nil {
		return Page{}, err
	}
	if rows > 0 && len(deals) == 0 {
		return Page{}, fmt.Errorf("Steam returned no readable discounted app prices")
	}
	start, _ := strconv.Atoi(q.Get("start"))
	next := start + rows
	if rows == 0 || next >= payload.Total {
		next = -1
	}
	result := Page{Deals: deals, Next: next, Total: payload.Total, Checked: time.Now().UTC().Format(time.RFC3339)}
	if p.cache == nil {
		p.cache = map[string]cached{}
	}
	if len(p.cache) >= 128 {
		p.cache = map[string]cached{}
	}
	p.cache[key] = cached{result, time.Now().Add(10 * time.Minute)}
	return result, nil
}

func (p *Plugin) ServeHTTP(_ *plugin.Context, w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("Mattermost-User-ID") == "" {
		http.Error(w, `{"error":"Sign in to browse deals"}`, 401)
		return
	}
	if r.Method != "GET" || r.URL.Path != "/deals" {
		http.NotFound(w, r)
		return
	}
	q := r.URL.Query()
	start, e1 := number(q, "start", 0, 100000)
	price, e2 := number(q, "price", 10000000, 10000000)
	cut, e3 := number(q, "discount", 0, 100)
	rating, e4 := number(q, "rating", 0, 100)
	count, e5 := number(q, "reviews", 0, 10000000)
	if e1 != nil || e2 != nil || e3 != nil || e4 != nil || e5 != nil || len(q.Get("search")) > 100 {
		http.Error(w, `{"error":"Invalid filters"}`, 400)
		return
	}
	sortValue, ok := sorts[q.Get("sort")]
	if !ok && q.Get("sort") != "" {
		http.Error(w, `{"error":"Invalid sort"}`, 400)
		return
	}
	selected := []string{}
	for field, allowed := range map[string]map[string]string{"genre": tags, "feature": features} {
		if v := q.Get(field); v != "" {
			tag, ok := allowed[v]
			if !ok {
				http.Error(w, `{"error":"Invalid tag"}`, 400)
				return
			}
			selected = append(selected, tag)
		}
	}
	sort.Strings(selected)
	upstream := url.Values{"specials": {"1"}, "cc": {"us"}, "l": {"english"}, "infinite": {"1"}, "start": {strconv.Itoa(start)}, "count": {"50"}, "category1": {"998"}, "term": {q.Get("search")}, "sort_by": {sortValue}, "tags": {strings.Join(selected, ",")}}
	page, err := p.page(upstream)
	if err != nil {
		if err.Error() == "busy" {
			w.Header().Set("Retry-After", "2")
			http.Error(w, `{"error":"Please wait a moment before searching again."}`, 429)
		} else {
			p.API.LogWarn("Steam deals fetch failed", "reason", err.Error())
			http.Error(w, `{"error":"Steam is temporarily unavailable. Please try again shortly."}`, 502)
		}
		return
	}
	filtered := []Deal{}
	for _, d := range page.Deals {
		if d.Price <= price && d.Discount >= cut && (rating == 0 || d.Rating >= rating) && d.Reviews >= count {
			filtered = append(filtered, d)
		}
	}
	page.Deals = filtered
	_ = json.NewEncoder(w).Encode(page)
}

func main() { plugin.ClientMain(&Plugin{}) }
