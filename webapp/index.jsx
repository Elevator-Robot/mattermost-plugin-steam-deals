import {writeHeaders} from './http';
const React = window.React;
const {useState, useEffect, useRef} = React;
const ID = 'com.elevatorrobot.steam-deals';
const initial = {search: '', price: '', discount: '0', rating: '0', reviews: '0', genre: '', feature: '', sort: 'relevance'};
const money = (cents) => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format(cents / 100);

const css = `
.er-steam{height:100%;overflow:auto;padding:20px;background:var(--center-channel-bg);color:var(--center-channel-color)}
.er-steam *{box-sizing:border-box}.er-steam h2{font-size:22px;margin:0 0 6px;font-weight:700}
.er-steam .intro{opacity:.7;font-size:12px;line-height:1.6;margin-bottom:18px}
.er-steam form{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:16px;background:rgba(128,128,128,.08);border:1px solid rgba(128,128,128,.2);border-radius:12px}
.er-steam label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:600;min-width:0}.er-steam .wide{grid-column:1/-1}
.er-steam input,.er-steam select{width:100%;height:36px;border:1px solid rgba(128,128,128,.4);border-radius:6px;background:var(--center-channel-bg);color:var(--center-channel-color);padding:6px 8px;font-size:13px}
.er-steam button{border:1px solid rgba(128,128,128,.3);border-radius:6px;padding:8px 12px;background:transparent;color:var(--center-channel-color);font-weight:600;cursor:pointer}
.er-steam button:disabled{opacity:.45;cursor:wait}.er-steam .primary{background:var(--button-bg);color:var(--button-color);border-color:transparent}
.er-steam .actions{display:flex;gap:8px}.er-steam .meta{font-size:12px;opacity:.7;margin:14px 0;line-height:1.5}.er-steam .error{padding:12px;border:1px solid var(--error-text-color);border-radius:8px;margin:12px 0}
.er-steam article{overflow:hidden;border:1px solid rgba(128,128,128,.24);border-radius:12px;margin-bottom:14px;background:rgba(128,128,128,.04)}
.er-steam article img{width:100%;aspect-ratio:231/87;object-fit:cover;display:block;background:rgba(128,128,128,.1)}
.er-steam .body{padding:14px}.er-steam h3{font-size:16px;line-height:1.4;margin:0 0 10px;font-weight:700}.er-steam .prices{display:flex;align-items:center;gap:10px;margin-bottom:9px}
.er-steam .cut{background:#a4d007;color:#162000;font-weight:800;padding:4px 8px;border-radius:5px}.er-steam .price{font-weight:750;font-size:19px}.er-steam del{opacity:.55;font-size:12px}
.er-steam .rating{font-size:12px;margin-bottom:12px}.er-steam a{color:var(--link-color)}.er-steam .store-link{flex:1;padding:8px 0;font-weight:600}
.er-steam .notice{font-size:12px;padding:10px 0}.er-steam .load{width:100%;margin-bottom:15px}
`;

function Panel({store}) {
    const [filters, setFilters] = useState(initial);
    const [active, setActive] = useState(initial);
    const [deals, setDeals] = useState([]);
    const [next, setNext] = useState(null);
    const [checked, setChecked] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [sharing, setSharing] = useState('');
    const request = useRef(null);
    const config = store.getState().entities.general.config;
    const base = config.SiteURL ? new URL(config.SiteURL).pathname.replace(/\/$/, '') : '';

    async function load(values, start = 0, append = false) {
        request.current?.abort();
        const controller = new AbortController(); request.current = controller;
        setLoading(true); setError('');
        const query = new URLSearchParams({...values, start: String(start)});
        if (values.price === '') query.delete('price');
        else query.set('price', String(Math.round(Number(values.price) * 100)));
        try {
            const response = await fetch(`${base}/plugins/${ID}/deals?${query}`, {signal: controller.signal, credentials: 'same-origin'});
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Unable to load deals');
            setDeals((old) => Array.from(new Map([...(append ? old : []), ...data.deals].map((d) => [d.id, d])).values()));
            setNext(data.next); setChecked(data.checked);
        } catch (e) {
            if (e.name !== 'AbortError') setError(e.message);
        } finally {
            if (request.current === controller) setLoading(false);
        }
    }
    useEffect(() => {load(initial); return () => request.current?.abort();}, []);

    async function share(deal) {
        const state = store.getState();
        const channel = state.entities.channels.currentChannelId;
        if (!channel) {setNotice('Open a channel to share this deal.'); return;}
        setSharing(deal.id);setNotice('');
        try {
            const title = deal.title.replace(/[\[\]\\]/g, '\\$&').replace(/@/g, '@\u200b');
            const response = await fetch(`${base}/api/v4/posts`, {method: 'POST', credentials: 'same-origin', headers: writeHeaders(), body: JSON.stringify({channel_id: channel, message: `🎮 **[${title}](${deal.url})**\n**${money(deal.price)} · ${deal.discount}% off** on Steam (US).${deal.rating >= 0 ? ` ${deal.rating}% positive reviews.` : ''}\n_Price checked ${new Date(checked).toLocaleString()}; confirm on Steam before purchasing._`})});
            if (!response.ok) throw new Error('Could not share. Check your permission to post in this channel.');
            setNotice(`Shared to ${state.entities.channels.channels[channel]?.display_name || 'the current channel'}.`);
        } catch(e) {setNotice(e.message);} finally {setSharing('');}
    }
    const field = (name) => ({value: filters[name], onChange: (e) => setFilters({...filters, [name]: e.target.value})});
    const select = (name, label, choices) => <label>{label}<select {...field(name)}>{choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>;
    return <div className="er-steam">
        <style>{css}</style>
        <h2>Find your next game.</h2>
        <div className="intro">Steam deals · United States · USD<br/>Filter, explore, and share something worth playing.</div>
        <form onSubmit={(e) => {e.preventDefault();setActive({...filters});setDeals([]);setNext(null);load(filters);}}>
            <label className="wide">Search games<input placeholder="Search Steam sales…" maxLength={100} {...field('search')}/></label>
            <label>Maximum price ($)<input type="number" min="0" max="100000" step="0.01" placeholder="Any price" {...field('price')}/></label>
            {select('discount', 'Minimum discount', [['0','Any discount'],['25','25% off'],['50','50% off'],['75','75% off'],['90','90% off'],['100','Free to keep']])}
            {select('rating', 'Positive reviews', [['0','Any score'],['70','70%+'],['80','80%+'],['90','90%+'],['95','95%+']])}
            {select('reviews', 'Minimum reviews', [['0','Any count'],['100','100+'],['1000','1,000+'],['10000','10,000+']])}
            {select('genre', 'Genre / tag', [['','All genres'],['action','Action'],['adventure','Adventure'],['rpg','RPG'],['strategy','Strategy'],['simulation','Simulation'],['indie','Indie'],['casual','Casual'],['racing','Racing'],['sports','Sports'],['puzzle','Puzzle'],['horror','Horror'],['survival','Survival']])}
            {select('feature', 'Play style', [['','Any'],['singleplayer','Single-player'],['coop','Co-op'],['multiplayer','Multiplayer']])}
            {select('sort', 'Sort Steam results', [['relevance','Relevance'],['price','Lowest price'],['reviews','User reviews'],['released','Newest releases']])}
            <div className="actions wide"><button className="primary" type="submit" disabled={loading}>Find deals</button><button type="button" onClick={() => {setFilters(initial);setActive(initial);setDeals([]);setNext(null);load(initial);}}>Reset</button></div>
        </form>
        {error && <div className="error" role="alert">{error}<button onClick={() => load(active, next ?? 0, deals.length > 0)}>Retry</button></div>}
        <div className="meta">{deals.length} matching deals loaded{checked && <> · Checked {new Date(checked).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</>}<br/>Filters apply as Steam results are loaded. Use “Load more” to explore further.</div>
        {notice && <div className="notice" role="status">{notice}</div>}
        {deals.map((d) => <article key={d.id}>
            {d.image && <img src={d.image} alt="" loading="lazy" referrerPolicy="no-referrer"/>}
            <div className="body"><h3>{d.title}</h3>
                <div className="prices"><span className="cut">−{d.discount}%</span><del>{d.original}</del><span className="price">{d.price === 0 ? 'Free' : money(d.price)}</span></div>
                <div className="rating">{d.rating < 0 ? 'No review score available' : `${d.rating}% positive · ${d.reviews.toLocaleString()} reviews`}</div>
                <div className="actions"><a className="store-link" href={d.url} target="_blank" rel="noopener noreferrer">View on Steam ↗</a><button type="button" disabled={!!sharing} onClick={() => share(d)} title="Post this deal as yourself in the current channel">{sharing === d.id ? 'Sharing…' : 'Share to channel'}</button></div>
            </div>
        </article>)}
        {loading && <p role="status">Looking for deals…</p>}
        {!loading && !error && deals.length === 0 && <p>No matches in these results. Try broader filters{next >= 0 ? ' or load more.' : '.'}</p>}
        {next !== null && next >= 0 && <button className="load" disabled={loading} onClick={() => load(active, next, true)}>Load more Steam results</button>}
        <div className="meta">Prices can change. Confirm price and regional availability on Steam. Results use Steam’s public store listings, cached for up to 10 minutes. Not affiliated with Valve.</div>
    </div>;
}

class SteamDeals {
    initialize(registry, store) {
        const panel = registry.registerRightHandSidebarComponent(() => <Panel store={store}/>, 'Steam Deals');
        const open = () => store.dispatch(panel.toggleRHSPlugin);
        registry.registerChannelHeaderButtonAction(<span aria-hidden="true">🎮</span>, open, 'Steam Deals', 'Browse Steam deals');
        registry.registerMainMenuAction('Steam Deals', open);
    }
}
window.registerPlugin(ID, new SteamDeals());
