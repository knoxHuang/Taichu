import assert from 'node:assert/strict';
import { copyFile, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const output = await mkdtemp(join(tmpdir(), 'taichu-shot-workbench-'));
const local = join(output, 'prototype.html');
await copyFile(new URL('./prototype.html', import.meta.url), local);
const url = pathToFileURL(local);
console.log(output);
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const viewportSizes = [{ width: 1280, height: 800 }, { width: 800, height: 580 }, { width: 390, height: 720 }];
const metrics = [];
const layout = (page) => page.locator('#shell').getAttribute('data-layout');
const text = (page, id) => page.locator(id).textContent();
const focus = (page) => page.evaluate(() => document.activeElement.id || document.activeElement.textContent);
const shot = (page, index) => page.locator('#strip button').nth(index);
const click = (page, selector) => page.locator(selector).click();

async function geometry(page) {
  return page.evaluate(() => {
    // Intersect the element with the viewport and every scroll/clip ancestor.
    function visibleRect(element) {
      if (!element.checkVisibility()) return { width: 0, height: 0 };
      let { left, right, top, bottom } = element.getBoundingClientRect();
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const rect = parent.getBoundingClientRect();
        if (style.overflowX !== 'visible') {
          left = Math.max(left, rect.left);
          right = Math.min(right, rect.right);
        }
        if (style.overflowY !== 'visible') {
          top = Math.max(top, rect.top);
          bottom = Math.min(bottom, rect.bottom);
        }
      }
      return {
        width: Math.round(Math.max(0, Math.min(innerWidth, right) - Math.max(0, left))),
        height: Math.round(Math.max(0, Math.min(innerHeight, bottom) - Math.max(0, top))),
      };
    }
    const measure = (selector) => visibleRect(document.querySelector(selector));
    const fullyVisible = (element) => {
      const visible = visibleRect(element);
      const rect = element.getBoundingClientRect();
      return visible.width >= Math.floor(rect.width) && visible.height >= Math.floor(rect.height) && visible.width > 0;
    };
    const detail = document.querySelector('#detail');
    return {
      screen: measure('#screen'),
      previewHeight: Math.round(document.querySelector('#screen').getBoundingClientRect().height),
      playbackControl: fullyVisible(document.querySelector('#play')),
      chat: measure('#chat-input'),
      detail: measure('#detail'),
      fullyVisibleShots: [...document.querySelectorAll('#strip button')].filter(fullyVisible).length,
      fullyVisibleDetailControls: ['#draft', '#request', '#version-1'].filter((selector) => {
        const control = document.querySelector(selector);
        return control && fullyVisible(control);
      }),
      detailScrollPx: detail.hidden ? 0 : detail.scrollHeight - detail.clientHeight,
      horizontalOverflowPx: document.documentElement.scrollWidth - innerWidth,
    };
  });
}

async function previewVersion(page, id, v) {
  if (!(await page.locator('#detail').isVisible())) await shot(page, 2).click();
  await click(page, `#version-${id}`);
  assert.match(await text(page, '#preview-version'), new RegExp(`V${id}`));
  assert.equal(await page.locator('#preview').isVisible(), true);
  assert.equal(await page.locator('#detail').isVisible(), v !== 'c');
}

async function exercise(page, v, size) {
  const draft = '俯拍不动，信封先落桌，手离开后停一秒。';
  const another = '改用暖光，下次再生成。';
  const prefix = `${size.width}-${v}`;
  url.searchParams.set('variant', v);
  await page.goto(url.href);
  assert.equal(await layout(page), v);
  assert.equal(await page.locator('#strip button').count(), 8);
  assert.equal(await page.locator('#chat-input').count(), 1);
  assert.deepEqual(await page.locator('.strip-status').allTextContents(), [...Array(4).fill('已生成'), ...Array(4).fill('待生成')]);
  const initial = await geometry(page);
  await shot(page, 2).click();
  assert.equal(await focus(page), 'detail-title');
  assert.equal(await text(page, '#detail-title'), '03 信封落桌');
  assert.match(await text(page, '#plan'), /桌沿留一掌距离/);
  assert.match(await text(page, '#submitted'), /镜头保持不动/);
  const selected = await geometry(page);
  await page.screenshot({ path: join(output, `${prefix}.png`) });
  assert.equal(selected.horizontalOverflowPx, 0);
  assert.ok(selected.chat.width && selected.chat.height);
  assert.equal(selected.screen.height > 0, v !== 'c');
  let clicksToPreview = 0;
  if (v === 'c') {
    await click(page, '#return');
    clicksToPreview = 1;
    assert.match(await focus(page), /03 信封落桌/);
  }
  await page.locator('#scrub').fill('1.6');
  await click(page, '#play');
  await page.waitForFunction(() => Number(document.querySelector('#scrub').value) > 1.6);
  await click(page, '#play');
  const originalCursor = await page.locator('#scrub').inputValue();
  if (v === 'c') await shot(page, 2).click();
  await page.locator('#draft').fill(draft);
  await page.locator('#draft').press('ArrowLeft');
  assert.equal(await layout(page), v);
  await page.locator('#chat-input').fill('AI 对话草稿');
  await click(page, '#next');
  assert.notEqual(await layout(page), v);
  assert.equal(await page.locator('#draft').inputValue(), draft);
  assert.equal(await page.locator('#chat-input').inputValue(), 'AI 对话草稿');
  assert.equal(await page.locator('#scrub').inputValue(), originalCursor);
  assert.equal(await focus(page), 'next');
  await click(page, '#prev');
  assert.equal(await layout(page), v);
  await page.locator('#detail-title').focus();
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await layout(page), v);
  assert.equal(await focus(page), 'detail-title');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await layout(page), v);
  assert.equal(await focus(page), 'detail-title');
  await shot(page, 7).click();
  assert.match(await text(page, '#detail-title'), /08 回信未寄/);
  assert.match(await text(page, '#submitted'), /尚无/);
  assert.match(await text(page, '#preview-version'), /分镜占位 · 待生成/);
  assert.ok(await page.locator('#play').isDisabled());
  assert.equal(await page.locator('#draft').inputValue(), '');
  await click(page, '#request');
  assert.match(await text(page, '#approval-target'), /第 08 镜/);
  await click(page, 'button[value="cancel"]');
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('已取消'));
  assert.equal(await shot(page, 7).locator('.strip-status').textContent(), '待生成');
  await shot(page, 2).click();
  assert.equal(await page.locator('#draft').inputValue(), draft);
  assert.equal(await page.locator('#scrub').inputValue(), originalCursor);
  await click(page, '#request');
  assert.match(await text(page, '#approval-target'), new RegExp(draft));
  await click(page, 'button[value="approve"]');
  await click(page, '#pause');
  assert.equal(await focus(page), 'resume');
  assert.equal(await shot(page, 2).locator('.strip-status').textContent(), '已暂停');
  assert.equal(await page.locator('#finish').count(), 0);
  await page.locator('#draft').fill(another);
  await shot(page, 4).click();
  await shot(page, 2).click();
  assert.equal(await page.locator('#draft').inputValue(), another);
  assert.match(await text(page, '#brief'), new RegExp(draft));
  await click(page, '#resume');
  assert.equal(await focus(page), 'pause');
  assert.equal(await shot(page, 2).locator('.strip-status').textContent(), '正在生成');
  await click(page, '#finish');
  assert.match(await text(page, '#submitted'), /镜头保持不动/);
  assert.equal(await shot(page, 2).locator('.strip-status').textContent(), '候选待采用');
  assert.deepEqual(await page.locator('.strip-status').allTextContents(), ['已生成', '已生成', '候选待采用', '已生成', '待生成', '待生成', '待生成', '待生成']);
  await previewVersion(page, 2, v);
  assert.match(await text(page, '#preview-version'), /候选/);
  assert.match(await text(page, '#preview-caption'), new RegExp(draft));
  await previewVersion(page, 1, v);
  assert.match(await text(page, '#preview-version'), /当前采用/);
  assert.equal(await page.locator('#scrub').inputValue(), originalCursor);
  await previewVersion(page, 2, v);
  if (v === 'c') await shot(page, 2).click();
  await page.getByRole('button', { name: '采用 V2' }).click();
  assert.match(await text(page, '#submitted'), new RegExp(draft));
  assert.match(await text(page, '#version-1'), /旧版/);
  await previewVersion(page, 1, v);
  assert.match(await text(page, '#preview-version'), /旧版/);
  await previewVersion(page, 2, v);
  assert.match(await text(page, '#preview-version'), /当前采用/);
  if (v === 'c') await shot(page, 2).click();
  await page.locator('#draft').press('Escape');
  assert.match(await focus(page), /03 信封落桌/);
  assert.equal(await page.locator('#detail').isVisible(), false);
  await shot(page, 7).click();
  await click(page, '#request');
  await click(page, 'button[value="approve"]');
  await click(page, '#finish');
  assert.match(await text(page, '#submitted'), /尚无/);
  assert.match(await text(page, '#version-1'), /候选/);
  await click(page, '#version-1');
  assert.match(await text(page, '#preview-caption'), /未封口的回信/);
  assert.match(await text(page, '#preview-version'), /V1 · 候选/);
  if (v === 'c') await shot(page, 7).click();
  await page.getByRole('button', { name: '采用 V1' }).click();
  assert.match(await text(page, '#submitted'), /未封口的回信/);
  assert.match(await text(page, '#preview-version'), /V1 · 当前采用/);
  await click(page, '#reset');
  assert.deepEqual(await page.locator('.strip-status').allTextContents(), [...Array(4).fill('已生成'), ...Array(4).fill('待生成')]);
  assert.equal(await page.locator('#chat-input').inputValue(), '');
  await shot(page, 2).click();
  await page.locator('#draft').fill('浏览器重开后，从样本开始。');
  await page.reload();
  assert.equal(await layout(page), v);
  assert.equal(await page.locator('#detail').isVisible(), false);
  await shot(page, 2).click();
  assert.equal(await page.locator('#draft').inputValue(), '');
  assert.equal(await page.locator('#version-2').count(), 0);
  return { ...size, variant: v, initial, selected, clicksToPreview, playbackRetained: true, draftRetained: true, chatDraftRetained: true, focusRetained: true };
}

try {
  for (const size of viewportSizes) {
    for (const v of ['a', 'b', 'c']) {
      const page = await browser.newPage({ offline: true, viewport: size });
      page.setDefaultTimeout(4500);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        const row = await exercise(page, v, size);
        assert.deepEqual(errors, []);
        console.log(JSON.stringify(row));
        metrics.push(row);
      } catch (error) {
        await page.screenshot({ path: join(output, `failure-${size.width}-${v}.png`) });
        throw new Error(`${size.width} × ${size.height}, 方案 ${v}，页面错误 ${errors.join('、')}`, { cause: error });
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await writeFile(join(output, 'sizes.json'), JSON.stringify(metrics, null, 2));
  await browser.close();
}
