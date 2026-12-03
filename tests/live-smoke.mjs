// Optional live check: accepts {url, token, userID} on stdin. Never logs credentials.
import {chromium} from '@playwright/test';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const {url, token, userID} = JSON.parse(input);
const browser = await chromium.launch();
try {
    const context = await browser.newContext({viewport: {width: 1440, height: 1100}});
    // Personal access tokens authenticate API calls, not normal login cookies.
    // Scope this header to this server's API/plugin routes, never image/CDN hosts.
    await context.route(`${url}/**`, (route) => {
        const path = new URL(route.request().url()).pathname;
        return route.continue({headers: {...route.request().headers(),
            ...((path.startsWith('/api/') || path.startsWith('/plugins/')) ? {Authorization: `Bearer ${token}`} : {}),
        }});
    });
    await context.addCookies([
        {name: 'MMAUTHTOKEN', value: token, url, httpOnly: true, secure: true, sameSite: 'Lax'},
        {name: 'MMUSERID', value: userID, url, secure: true, sameSite: 'Lax'},
    ]);
    const page = await context.newPage();
    await page.goto(`${url}/elevator-robot/channels/town-square`);
    await page.getByText('View in Browser', {exact: true}).click({timeout: 10000}).catch(() => {});
    const button = page.getByText('🎮', {exact: true}).first();
    try {
        await button.waitFor({state: 'visible', timeout: 30000});
    } catch (error) {
        console.log('Page path:', new URL(page.url()).pathname);
        throw error;
    }
    await button.click();
    const panel = page.locator('.er-steam');
    await panel.locator('article').first().waitFor({state: 'visible', timeout: 30000});
    console.log('Live Mattermost plugin panel rendered with', await panel.locator('article').count(), 'Steam deals.');
    await panel.screenshot({path: 'dist/live-steam-deals.png'});
    await context.close();
} finally {
    await browser.close();
}
