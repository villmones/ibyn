// Safe Cloudflare Pages Function for Open Graph tags
function parseFrontmatter(rawText) {
    const match = rawText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const metadata = {};
    if (!match) return metadata;

    const lines = match[1].split(/\r?\n/);
    let currentKey = null;
    let buffer = [];

    const saveField = (key, linesBuf) => {
        if (!key || linesBuf.length === 0) return;
        let value = linesBuf.join(" ").trim();
        // Strip matching surrounding single or double quotes
        value = value.replace(/^["']([\s\S]*)["']$/, "$1").trim();
        // Unescape YAML doubled single quotes and escaped double quotes
        value = value.replace(/''/g, "'").replace(/\\"/g, '"');
        metadata[key.toLowerCase()] = value;
    };

    for (const line of lines) {
        const keyValMatch = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
        if (keyValMatch) {
            saveField(currentKey, buffer);
            buffer = [];
            currentKey = keyValMatch[1].trim();
            const val = keyValMatch[2].trim();
            // Skip YAML multiline block indicators (>, >-, >+, |, |-, |+)
            if (/^[|>][+-]?$/.test(val)) {
                buffer = [];
            } else if (val !== "") {
                buffer = [val];
            }
        } else if (currentKey && (line.startsWith(" ") || line.startsWith("\t"))) {
            const trimmed = line.trim();
            if (trimmed !== "") {
                buffer.push(trimmed);
            }
        }
    }
    saveField(currentKey, buffer);
    return metadata;
}

// Escape HTML special characters for safe injection into meta tags and title
function escapeHtml(str) {
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

export async function onRequest(context) {
    const { request, env } = context;
    const url = new URL(request.url);
    const slug = url.pathname.replace(/^\/+|\/+$/g, "");

    // Pass through if path is empty, /ai, /ai.html, or a static file with an extension
    if (!slug || slug === "ai" || slug === "ai.html" || slug.includes(".")) {
        return context.next();
    }

    try {
        // Fetch the base index.html directly from static assets
        const indexResponse = await env.ASSETS.fetch(new URL("/index.html", request.url));
        let html = await indexResponse.text();

        // Fetch article markdown from jsDelivr CDN using the slug
        const mdUrl = `https://cdn.jsdelivr.net/gh/villmones/ibyn@main/content/artikler/${slug}.md`;
        const mdRes = await fetch(mdUrl);

        if (mdRes.ok) {
            const mdText = await mdRes.text();
            const meta = parseFrontmatter(mdText);

            // Fall back to first Markdown heading or image if missing from frontmatter
            const bodyTitleMatch = mdText.match(/^#\s+(.+)$/m);
            const bodyImgMatch = mdText.match(/!\[.*?\]\((.*?)\)/);

            const rawTitle = meta.title || (bodyTitleMatch ? bodyTitleMatch[1].trim() : "iByn.no");
            const rawDesc =
                meta.summary ||
                meta.description ||
                meta.ingress ||
                meta.excerpt ||
                "Uavhengig analyseplattform med fokus på Mosjøen og Vefsn.";
            let image =
                meta.image ||
                meta.bilde ||
                meta.thumbnail ||
                (bodyImgMatch ? bodyImgMatch[1].trim() : "https://www.ibyn.no/images/ibyn-logo.png");

            if (image && !image.startsWith("http")) {
                image = `https://www.ibyn.no/${image.replace(/^(\.\.\/)+/, "").replace(/^\/+/, "")}`;
            }

            const title = escapeHtml(rawTitle);
            const description = escapeHtml(rawDesc);
            const safeImage = escapeHtml(image);
            const safeUrl = escapeHtml(url.href);

            // Inject Open Graph and standard meta tags for scrapers
            html = html.replace(/<title>.*?<\/title>/i, () => `<title>${title} | iByn.no</title>`);
            html = html.replace(/<meta\s+name=["']description["'][^>]*>/i, () => `<meta name="description" content="${description}">`);
            html = html.replace(/<meta\s+property=["']og:title["'][^>]*>/i, () => `<meta property="og:title" content="${title}">`);
            html = html.replace(/<meta\s+property=["']og:description["'][^>]*>/i, () => `<meta property="og:description" content="${description}">`);
            html = html.replace(/<meta\s+property=["']og:image["'][^>]*>/i, () => `<meta property="og:image" content="${safeImage}">`);
            html = html.replace(/<meta\s+property=["']og:url["'][^>]*>/i, () => `<meta property="og:url" content="${safeUrl}">`);
        }

        // Set hash cleanly in browser history using slug
        const hashScript = `<script>if(!window.location.hash){window.location.hash="${slug}";}</script></head>`;
        html = html.replace(/<\/head>/i, () => hashScript);

        return new Response(html, {
            status: 200,
            headers: { "content-type": "text/html;charset=UTF-8" }
        });
    } catch (e) {
        // Fallback to standard static response if anything fails
        return context.next();
    }
}
