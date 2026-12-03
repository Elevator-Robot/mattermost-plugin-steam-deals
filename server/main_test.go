package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const fixture = `<a class="search_result_row" data-ds-appid="123" data-ds-itemkey="App_123">
<img src="https://shared.fastly.steamstatic.com/game.jpg"><span class="title">Game &amp; Friends</span>
<span class="search_review_summary" data-tooltip-html="Very Positive&lt;br&gt;92% of the 1,234 user reviews are positive."></span>
<div class="discount_block" data-price-final="499" data-discount="75"><div class="discount_original_price">$19.99</div></div></a>
<a class="search_result_row" data-ds-appid="123,456" data-ds-itemkey="Sub_1"><span class="title">Bundle</span></a>`

func TestParseSteamPricesAndReviews(t *testing.T) {
	deals, rows, err := parse(fixture)
	if err != nil || rows != 2 || len(deals) != 1 {
		t.Fatalf("unexpected parse: %v %d %v", deals, rows, err)
	}
	d := deals[0]
	if d.Price != 499 || d.Rating != 92 || d.Reviews != 1234 || d.Title != "Game & Friends" {
		t.Fatalf("wrong deal: %+v", d)
	}
	deals, _, _ = parse(strings.ReplaceAll(fixture, `data-price-final="499"`, `data-price-final="unknown"`))
	if len(deals) != 0 {
		t.Fatal("unknown prices must not appear free")
	}
}

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestAuthenticatedFilteringAndCache(t *testing.T) {
	old := client
	defer func() { client = old }()
	calls := 0
	client = &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.URL.Host != "store.steampowered.com" || r.URL.Query().Get("cc") != "us" || r.URL.Query().Get("tags") != "1685,19" {
			t.Fatalf("unexpected request: %s", r.URL)
		}
		b, _ := json.Marshal(map[string]any{"success": 1, "results_html": fixture, "total_count": 100})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(b)))}, nil
	})}
	p := &Plugin{}
	request := func(path string, auth bool) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", path, nil)
		if auth {
			r.Header.Set("Mattermost-User-ID", "user")
		}
		w := httptest.NewRecorder()
		p.ServeHTTP(nil, w, r)
		return w
	}
	if w := request("/deals", false); w.Code != 401 {
		t.Fatal("anonymous access allowed")
	}
	if w := request("/deals?genre=invalid", true); w.Code != 400 {
		t.Fatal("invalid genre allowed")
	}
	if w := request("/deals?price=-1", true); w.Code != 400 {
		t.Fatal("negative price allowed")
	}
	w := request("/deals?genre=action&feature=coop&price=500&rating=90", true)
	var page Page
	_ = json.Unmarshal(w.Body.Bytes(), &page)
	if w.Code != 200 || len(page.Deals) != 1 || page.Next != 2 {
		t.Fatalf("unexpected page %d %s", w.Code, w.Body.String())
	}
	w = request("/deals?genre=action&feature=coop&price=400", true)
	_ = json.Unmarshal(w.Body.Bytes(), &page)
	if w.Code != 200 || len(page.Deals) != 0 || calls != 1 {
		t.Fatal("filters should reuse cached upstream pages")
	}
}
