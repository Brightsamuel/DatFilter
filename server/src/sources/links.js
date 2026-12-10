// Following links: after reading a link typed in, also read the pages it links
// to, when "Also read the pages they link to" is ticked.
//
// Within limits: the same site only (with or without "www."), one level deep
// (the links of those pages aren't followed), at most 30 pages per link and
// 2 minutes per run, and nothing read twice. And politely: robots.txt is read
// first and obeyed (RFC 9309), and a site gets one request at a time, at least
// a second apart (longer if its robots.txt asks, up to 10 s).

import { setTimeout as wait } from 'node:timers/promises';
import { load } from 'cheerio';
import robotsParser from 'robots-parser';
import { config } from '../config.js';
import { download, DownloadProblem, readPage } from './url.js';

/** The name robots.txt rules are looked up for (then "*"). */
const ROBOT_NAME = 'DatFilter';

// Links to files that hold no people: pictures, sound and video, archives, fonts, code, programs.
const NOT_PEOPLE =
  /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|heic|mp[34]|m4[av]|wav|ogg|oga|flac|aac|webm|mov|avi|mkv|wmv|zip|rar|7z|tar|gz|tgz|bz2|xz|woff2?|ttf|otf|eot|css|js|mjs|map|exe|msi|dmg|apk|iso|bin|deb|rpm|jar)$/i;
// Links inside these are menus: they come after the page's own links.
const MENUS = 'nav, header, footer';

/** "www.example.com" and "example.com" are one site; so are its http:// and https:// pages. */
const siteOf = (url) => `${url.hostname.replace(/^www\./i, '')}:${url.port}`;

/** The address without its #part, which points within the same page. */
function pageKey(url) {
  const copy = new URL(url);
  copy.hash = '';
  return copy.href;
}

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * The links in a page worth following, as full addresses: links in the page's
 * content first, then those only in its menus. Leaves out links to the same
 * page, rel="nofollow" links, mail, phone and script links, and files that hold
 * no people.
 * @param {string} html
 * @param {URL | string} pageUrl the page's own address, which relative links start from
 * @returns {string[]}
 */
export function pageLinks(html, pageUrl) {
  const $ = load(html);
  let base = new URL(pageUrl);
  const baseHref = $('base[href]').first().attr('href');
  if (baseHref) {
    try {
      base = new URL(baseHref.trim(), base);
    } catch {
      // a broken <base>: links start from the page itself
    }
  }

  const here = pageKey(pageUrl);
  const found = new Map(); // address -> true when it's linked from the page's content
  $('a[href], area[href]').each((_, element) => {
    const rel = ($(element).attr('rel') ?? '').toLowerCase().split(/\s+/);
    if (rel.includes('nofollow')) return;
    let url;
    try {
      url = new URL($(element).attr('href').trim(), base);
    } catch {
      return;
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return;
    if (NOT_PEOPLE.test(url.pathname)) return;
    const key = pageKey(url);
    if (key === here) return;
    const inContent = $(element).closest(MENUS).length === 0;
    found.set(key, found.get(key) || inContent);
  });
  const links = [...found];
  return [...links.filter(([, inContent]) => inContent), ...links.filter(([, inContent]) => !inContent)].map(([key]) => key);
}

// ── Taking turns

const now = (ctx) => (ctx.deps?.now ?? Date.now)();
const sleep = (ms, ctx) => (ctx.deps?.sleep ?? ((delay, signal) => wait(delay, undefined, { signal })))(ms, ctx.deps?.signal);

/** What following links keeps for the whole run, across all the links typed in. */
function runState(ctx) {
  ctx.following ??= {
    seen: new Set(), // pages read or being read
    robots: new Map(), // origin -> Promise of its rules
    sites: new Map(), // site -> its turns
    until: now(ctx) + config.follow.timeMs,
  };
  return ctx.following;
}

/** One site's requests, one at a time. */
function siteTurns(state, site) {
  if (!state.sites.has(site)) state.sites.set(site, { queue: Promise.resolve(), last: 0, delayMs: config.follow.minDelayMs });
  return state.sites.get(site);
}

/**
 * Run `task` when it's this site's turn: after the requests before it, and a pause.
 * Resolves to null, without running it, when the time for following links is up.
 */
function inTurn(turns, state, ctx, task) {
  const turn = turns.queue.then(async () => {
    const ready = turns.last + turns.delayMs;
    if (Math.max(ready, now(ctx)) >= state.until) return null;
    if (ready > now(ctx)) await sleep(ready - now(ctx), ctx);
    try {
      return await task();
    } finally {
      turns.last = now(ctx);
    }
  });
  turns.queue = turn.catch(() => {}); // the next turn comes, whatever happened to this one
  return turn;
}

// ── robots.txt

/**
 * A site's robots.txt, read once per run: { allows(url), delayMs }, or { unreadable }
 * when it couldn't be read, in which case nothing may be read (RFC 9309, 2.3.1.4).
 */
function robotsFor(origin, state, ctx) {
  if (!state.robots.has(origin)) state.robots.set(origin, readRobots(origin, ctx));
  return state.robots.get(origin);
}

async function readRobots(origin, ctx) {
  const { minDelayMs, maxCrawlDelayMs, robotsMaxBytes } = config.follow;
  const address = `${origin}/robots.txt`;
  try {
    const { buffer } = await download(address, ctx, { maxBytes: robotsMaxBytes, truncate: true, accept: 'text/plain,*/*;q=0.5' });
    const robots = robotsParser(address, buffer.toString('utf8'));
    const crawlDelay = robots.getCrawlDelay(ROBOT_NAME);
    const delayMs = Number.isFinite(crawlDelay) ? Math.min(Math.max(crawlDelay * 1000, minDelayMs), maxCrawlDelayMs) : minDelayMs;
    return { allows: (url) => robots.isAllowed(url, ROBOT_NAME) !== false, delayMs };
  } catch (error) {
    if (!(error instanceof DownloadProblem)) throw error;
    // No robots.txt (404 and the like): the site sets no rules (RFC 9309, 2.3.1.3).
    if (error.status >= 400 && error.status < 500) return { allows: () => true, delayMs: minDelayMs };
    return { unreadable: error.message };
  }
}

// ── Following

/** The note on the link that was followed: what was read, and why the rest wasn't. */
function followNote({ links, read, robots, unreadable, overLimit, outOfTime }) {
  if (!links) return 'It links to no other pages on this site.';
  const sentences = [];
  if (read) sentences.push(`Followed ${plural(read, 'link')} on this site.`);
  const which = read ? '' : ' on this site';
  if (robots) sentences.push(`${plural(robots, 'link')}${which} ${robots === 1 ? 'wasn’t' : 'weren’t'} read because the site asks robots not to.`);
  if (unreadable.count) {
    sentences.push(
      `${plural(unreadable.count, 'link')}${which} ${unreadable.count === 1 ? 'wasn’t' : 'weren’t'} read because the site’s robots.txt couldn’t be read (${lowerFirst(unreadable.reason.replace(/\.$/, ''))}), so robots should stay away.`,
    );
  }
  if (overLimit) sentences.push(`${plural(overLimit, 'more link')} ${overLimit === 1 ? 'wasn’t' : 'weren’t'} read because the limit is ${config.follow.maxPages} pages per link.`);
  if (outOfTime) {
    sentences.push(`${plural(outOfTime, 'more link')} ${outOfTime === 1 ? 'wasn’t' : 'weren’t'} read because following links stops after ${config.follow.timeMs / 60_000} minutes.`);
  }
  return sentences.join(' ') || 'The pages it links to on this site were read already, for another link.';
}

/**
 * Read the pages a page links to on the same site, one level deep.
 * @param {{ url: URL, html: string }} page the page that was read
 * @param {object} ctx extraction context; ctx.deps.now and ctx.deps.sleep stand in for the clock in tests
 * @param {string} [from] the address the page's own documents show
 * @returns {Promise<{ documents: object[], note: string }>} documents carry `linkedFrom`: that address
 */
export async function followLinks(page, ctx, from = page.url.href) {
  const state = runState(ctx);
  const site = siteOf(page.url);
  const links = pageLinks(page.html, page.url).filter((href) => siteOf(new URL(href)) === site);
  const turns = siteTurns(state, site);
  turns.last = Math.max(turns.last, now(ctx)); // the page itself was just requested

  const counts = { links: links.length, read: 0, robots: 0, unreadable: { count: 0, reason: '' }, overLimit: 0, outOfTime: 0 };
  const documents = [];
  const robotsAllow = async (url) => {
    const robots = await robotsFor(url.origin, state, ctx);
    return !robots.unreadable && robots.allows(url.href);
  };
  // A redirect stays on the site, and robots.txt is asked again for where it leads.
  const checkRedirect = async (url) => {
    if (siteOf(url) !== site) return 'It leads to another site, so it wasn’t followed.';
    return (await robotsAllow(url)) ? '' : 'It leads to a page the site asks robots not to read, so it wasn’t read.';
  };

  for (const href of links) {
    if (ctx.deps?.signal?.aborted) break;
    if (state.seen.has(href)) continue; // read already in this run
    if (counts.read >= config.follow.maxPages) {
      counts.overLimit += 1;
      continue;
    }
    if (now(ctx) >= state.until) {
      counts.outOfTime += 1;
      continue;
    }
    state.seen.add(href); // claimed now, before any pause, so another link's page skips it
    const robots = await robotsFor(new URL(href).origin, state, ctx);
    if (robots.unreadable) {
      counts.unreadable.count += 1;
      counts.unreadable.reason = robots.unreadable;
      continue;
    }
    if (!robots.allows(href)) {
      counts.robots += 1;
      continue;
    }

    turns.delayMs = Math.max(turns.delayMs, robots.delayMs);
    let result;
    try {
      result = await inTurn(turns, state, ctx, () => readPage(href, ctx, { checkRedirect }));
    } catch (error) {
      if (ctx.deps?.signal?.aborted) break; // Cancel stopped the pause
      throw error;
    }
    if (!result) {
      state.seen.delete(href);
      counts.outOfTime += 1;
      continue;
    }
    counts.read += 1;
    if (result.page) state.seen.add(pageKey(result.page.url)); // where it redirected to
    documents.push(...result.documents.map((doc) => ({ ...doc, linkedFrom: from })));
  }
  return { documents, note: followNote(counts) };
}

/**
 * Read a link typed in; with ctx.followLinks, also the pages it links to on the
 * same site, right after it. Never throws (see readPage).
 * @returns {Promise<object[]>} documents
 */
export async function readLink(raw, ctx) {
  if (!ctx.followLinks) return (await readPage(raw, ctx)).documents;

  const state = runState(ctx);
  try {
    state.seen.add(pageKey(new URL(String(raw).trim()))); // so another link's page doesn't read it again
  } catch {
    // not a link: readPage says so
  }
  const { documents, page } = await readPage(raw, ctx);
  if (!page || ctx.deps?.signal?.aborted) return documents;
  state.seen.add(pageKey(page.url));

  const first = documents[0];
  const { documents: followed, note } = await followLinks(page, ctx, first?.url);
  if (first) first.note = first.note ? `${first.note} ${note}` : note;
  return [...documents, ...followed];
}
