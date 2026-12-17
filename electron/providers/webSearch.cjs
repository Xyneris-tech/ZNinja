async function searchTavily(query, apiKey, maxResults = 5, signal) {
    if (!apiKey) throw new Error('Tavily API key is missing.');
    const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            api_key: apiKey,
            query,
            search_depth: 'basic',
            max_results: maxResults,
            include_answer: true
        }),
        signal
    });
    if (!res.ok) throw new Error(`Tavily error (${res.status})`);
    const json = await res.json();
    const results = (json.results || []).map(r => ({
        title: r.title || 'Source',
        url: r.url || '',
        content: r.content || ''
    }));
    if (json.answer) {
        results.unshift({ title: 'Tavily Summary', url: '', content: json.answer });
    }
    return results;
}

async function searchSerper(query, apiKey, maxResults = 5, signal) {
    if (!apiKey) throw new Error('Serper API key is missing.');
    const res = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-API-KEY': apiKey
        },
        body: JSON.stringify({ q: query, num: maxResults }),
        signal
    });
    if (!res.ok) throw new Error(`Serper error (${res.status})`);
    const json = await res.json();
    const results = [];
    if (json.answerBox?.snippet || json.answerBox?.answer) {
        results.push({
            title: json.answerBox.title || 'Answer Box',
            url: json.answerBox.link || '',
            content: json.answerBox.answer || json.answerBox.snippet
        });
    }
    for (const item of (json.organic || []).slice(0, maxResults)) {
        results.push({
            title: item.title || 'Result',
            url: item.link || '',
            content: item.snippet || ''
        });
    }
    return results;
}

function cleanQuery(raw) {
    return String(raw || '')
        .replace(/^(\[(Search|Think|Deep Research):\s*|(Search|Think|Deep Research):\s*)+/i, '')
        .replace(/\]$/, '')
        .trim();
}

function withTimeout(signal, ms = 8000) {
    const timeout = AbortSignal.timeout(ms);
    return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function toKeywordQuery(q) {
    const stop = new Set(['search', 'who', 'what', 'when', 'where', 'why', 'how', 'is', 'are', 'was', 'were', 'did', 'do', 'does', 'the', 'a', 'an', 'and', 'or', 'in', 'of', 'for', 'to', 'on', 'won', 'win']);
    const words = q.replace(/[?!.,]/g, ' ').split(/\s+/).filter(w => w && !stop.has(w.toLowerCase()));
    return words.length >= 2 ? words.join(' ') : q;
}

async function searchKeyless(query, _apiKey, maxResults = 5, signal) {
    const reqSignal = withTimeout(signal, 8000);
    const encoded = encodeURIComponent(query);
    const wikiEncoded = encodeURIComponent(toKeywordQuery(query));
    const headers = { 'User-Agent': 'ZNinja (Desktop)' };

    const ddgPromise = fetch(`https://api.duckduckgo.com/?q=${encoded}&format=json&no_html=1&skip_disambig=1`, { signal: reqSignal })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null);

    const wikiPromise = fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${wikiEncoded}&srlimit=${Math.min(maxResults, 4)}&format=json&utf8=1`, {
        headers,
        signal: reqSignal
    })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null);

    const [ddg, wiki] = await Promise.all([ddgPromise, wikiPromise]);
    const results = [];

    if (ddg?.AbstractText) {
        results.push({
            title: ddg.Heading || 'DuckDuckGo Summary',
            url: ddg.AbstractURL || '',
            content: ddg.AbstractText
        });
    }
    for (const topic of (ddg?.RelatedTopics || []).slice(0, 2)) {
        if (topic?.Text && topic?.FirstURL) {
            results.push({ title: 'Related Topic', url: topic.FirstURL, content: topic.Text });
        }
    }

    const rawHits = wiki?.query?.search || [];
    const years = (query.match(/\b(19|20)\d{2}\b/g) || []);
    const wikiHits = [...rawHits].sort((a, b) => {
        const aHasYear = years.some(y => a.title.includes(y)) ? 1 : 0;
        const bHasYear = years.some(y => b.title.includes(y)) ? 1 : 0;
        return bHasYear - aHasYear;
    });

    const extractTargets = wikiHits.slice(0, 2);
    const extractedTitles = new Set();

    await Promise.all(extractTargets.map(async (hit) => {
        try {
            const parseRes = await fetch(
                `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(hit.title)}&prop=text&format=json`,
                { headers, signal: reqSignal }
            );
            if (!parseRes.ok) return;
            const parseJson = await parseRes.json();
            const html = parseJson?.parse?.text?.['*'] || '';
            const text = html
                .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                .replace(/<[^>]+>/g, ' ')
                .replace(/&#91;\s*\d+\s*&#93;/g, '')
                .replace(/&quot;/g, '"')
                .replace(/&amp;/g, '&')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 1800);
            if (text) {
                extractedTitles.add(hit.title);
                results.push({
                    title: `${hit.title} (Wikipedia)`,
                    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`,
                    content: text
                });
            }
        } catch {}
    }));

    for (const item of wikiHits) {
        if (extractedTitles.has(item.title)) continue;
        const snippet = (item.snippet || '').replace(/<[^>]+>/g, '');
        results.push({
            title: `${item.title} (Wikipedia)`,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
            content: snippet
        });
    }
    return results.slice(0, maxResults);
}

const SEARCH_HANDLERS = {
    tavily: searchTavily,
    serper: searchSerper,
    keyless: searchKeyless
};

async function runWebSearch(query, { searchProvider = 'keyless', searchApiKey = '', maxResults = 5, signal } = {}) {
    const handler = SEARCH_HANDLERS[searchProvider];
    const cleaned = cleanQuery(query);
    if (!handler || !cleaned) return [];
    try {
        return await handler(cleaned, searchApiKey, maxResults, withTimeout(signal, 10000));
    } catch (err) {
        console.warn(`Web search (${searchProvider}) failed:`, err.message);
        return [];
    }
}

function formatSearchContext(results) {
    if (!results || results.length === 0) return '';
    const lines = results.map((r, i) => {
        const src = r.url ? ` (${r.url})` : '';
        return `[${i + 1}] ${r.title}${src}: ${r.content}`;
    });
    return `Current Date: ${new Date().toDateString()}\nWeb Search Context (use these up-to-date results over your training cutoff and cite source URLs):\n${lines.join('\n')}`;
}

module.exports = {
    SEARCH_HANDLERS,
    runWebSearch,
    formatSearchContext
};
