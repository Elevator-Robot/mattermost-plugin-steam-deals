import {test, expect} from '@playwright/test';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';

test('filters prices, paginates, and shares a selected deal to the current channel', async ({page}) => {
    const host = await build({entryPoints: ['tests/host.jsx'], bundle: true, write: false, define: {'process.env.NODE_ENV': '"production"'}});
    const requests = []; const posts = [];
    const deal = {id:'123',title:'Test Adventure',url:'https://store.steampowered.com/app/123/',image:'',price:499,original:'$19.99',discount:75,rating:92,reviews:1234};
    await page.route('http://steam-deals.test/**', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/deals')) {
            requests.push(url.searchParams);
            const more = url.searchParams.get('start') === '25';
            await route.fulfill({json:{deals:[more ? {...deal,id:'456',title:'Another Adventure'} : deal],next:more ? -1 : 25,total:50,checked:new Date().toISOString()}});
        } else if (url.pathname === '/api/v4/posts') {
            expect(route.request().headers()['x-csrf-token']).toBe('synthetic-csrf');
            posts.push(route.request().postDataJSON()); await route.fulfill({json:{id:'post123'}});
        } else {
            await route.fulfill({contentType:'text/html',body:'<html><body style="margin:0;background:#1e2128;color:#ddd;--center-channel-bg:#1e2128;--center-channel-color:#ddd;--button-bg:#467edb;--button-color:#fff;--link-color:#81b4ff"><div id="root" style="width:420px;height:100vh"></div></body></html>'});
        }
    });
    await page.goto('http://steam-deals.test/');
    await page.evaluate(() => {document.cookie='MMCSRF=synthetic-csrf; Path=/; SameSite=Lax';});
    await page.addScriptTag({content:host.outputFiles[0].text});
    await page.addScriptTag({content:await readFile('dist/webapp/main.js','utf8')});
    await expect(page.getByRole('heading',{name:'Test Adventure'})).toBeVisible();
    await page.getByLabel('Maximum price ($)').fill('10');
    await page.getByLabel('Minimum discount').selectOption('50');
    await page.getByLabel('Genre / tag').selectOption('rpg');
    await page.getByRole('button',{name:'Find deals',exact:true}).click();
    await expect.poll(() => requests.at(-1).get('price')).toBe('1000');
    expect(requests.at(-1).get('discount')).toBe('50');
    expect(requests.at(-1).get('genre')).toBe('rpg');
    await page.getByRole('button',{name:'Load more Steam results'}).click();
    await expect(page.getByRole('heading',{name:'Another Adventure'})).toBeVisible();
    expect(requests.at(-1).get('start')).toBe('25');
    await page.getByRole('button',{name:'Share to channel',exact:true}).first().click();
    await expect(page.getByRole('status')).toHaveText('Shared to Games.');
    expect(posts[0].channel_id).toBe('channel123');
    expect(posts[0].message).toContain('$4.99');
    await page.screenshot({path:'dist/steam-deals-preview.png',fullPage:true});
});
