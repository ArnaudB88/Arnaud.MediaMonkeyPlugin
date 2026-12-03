let rGenius = new LyricsSource();

// Temporary diagnostics. With geniusDebug = true, a failed lookup shows these notes
// as the lyrics result (provider "Genius (debug)") instead of "lyrics not found".
var geniusDebug = false;
var geniusDebugLines = [];
function geniusLog(msg) {
    geniusDebugLines.push(String(msg).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    try {
        if (window.callODS) window.callODS('Genius lyrics: ' + msg);
    } catch (ex) { }
}
function geniusShowDebug() {
    whatNext('[Genius debug]<br>' + geniusDebugLines.join('<br>'), 'Genius (debug)');
}
// MediaMonkey passes failed downloads to onFailure with the HTTP status in err.responseCode
// and the body in err.response (these do not show up in JSON.stringify).
function describeGeniusError(err) {
    if (!err) return 'no error details';
    let parts = [];
    if (err.responseCode) parts.push('HTTP ' + err.responseCode);
    if (err.message) parts.push(err.message);
    if (err.response) parts.push('response start: ' + String(err.response).substring(0, 200).replace(/\s+/g, ' '));
    if (parts.length) return parts.join(', ');
    try {
        return JSON.stringify(err);
    } catch (ex) {
        return String(err);
    }
}

function extractDivContent(html, start) {
    let depth = 1;
    let pos = start;
    while (pos < html.length && depth > 0) {
        let openIdx = html.indexOf('<div', pos);
        let closeIdx = html.indexOf('</div>', pos);
        if (closeIdx === -1) break;
        if (openIdx !== -1 && openIdx < closeIdx) {
            depth++;
            pos = openIdx + 4;
        } else {
            depth--;
            pos = closeIdx + 6;
        }
    }
    return html.substring(start, pos);
}

rGenius.onSuccess = function (html, xml) {
    let l = '';
    let p = '';
    geniusDebugLines = [];
    try {
        let marker = 'data-lyrics-container="true"';
        geniusLog('onSuccess: received ' + (html ? html.length : 0) + ' chars, title: '
            + ((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html || '') || [])[1] || '(none)')
            + ', lyrics containers: ' + (html ? html.split(marker).length - 1 : 0)
            + ', start: ' + (html || '').substring(0, 200).replace(/\s+/g, ' '));
        let pos = 0;
        let idx;

        while ((idx = html.indexOf(marker, pos)) !== -1) {
            let start = html.indexOf('>', idx) + 1;
            let chunk = extractDivContent(html, start);

            // Verwijder SVG-elementen
            chunk = chunk.replaceAll(/<svg[\s\S]*?<\/svg>/gi, '');

            // Witregel VOOR sectie-header, geen <br> erna
            chunk = chunk.replaceAll(/(\[[^\]]+\])/g, '<br><br>$1');

            // Strip alle HTML-tags behalve <br>
            chunk = chunk.replaceAll(/<(?!br\s*\/?>)[^>]+>/gi, '');

            let trimmed = chunk.trim();
            if (trimmed.length > 5) {
                l += trimmed + '<br><br>';
            }
            pos = start;
        }

        // Strip alles vóór de eerste sectie-header
        let firstHeader = l.indexOf('[');
        if (firstHeader > 0) {
            l = l.substring(firstHeader);
        } else if (firstHeader === -1) {
            // No section headers: strip Genius header preamble (e.g. "3 ContributorsDusk Lyrics")
            l = l.replace(/^\d+\s*Contributors[\s\S]*?Lyrics/i, '');
        }

        // Drop a leading translation section when the original lyrics follow it.
        l = l.replace(/^\[[^\]]*(?:translation|übersetzung)\][\s\S]*?(?=<br><br>\[)/i, '');

        geniusLog('onSuccess: parsed ' + l.length + ' chars before cleanupLyrics');
        l = cleanupLyrics(l);
        geniusLog('onSuccess: ' + (l ? l.length : 0) + ' chars after cleanupLyrics');
        if (l) p = 'genius.com';
    } catch (ex) {
        geniusLog('onSuccess: exception ' + ex);
        l = '';
    }
    if (!l && geniusDebug) {
        geniusShowDebug();
        return;
    }
    whatNext(l, p);
};

rGenius.onFailure = function (err) {
    geniusDebugLines = [];
    geniusLog('onFailure: download failed: ' + describeGeniusError(err));
    if (geniusDebug) {
        geniusShowDebug();
        return;
    }
    requestNext();
}
rGenius.host = 'https://genius.com/%artist%-%title%-lyrics';
rGenius.sendString = '';
rGenius.name = 'Genius';
function formatGeniusSegment(s) {
    return s.normalize('NFD').replaceAll(/[\u0300-\u036f]/g, '').replaceAll(/&/g, 'and').replaceAll(/\s+/g, '-').replaceAll(/['\u2018\u2019]+/g, '').replaceAll(/[{()}$?.,]/g, '').toLowerCase();
}
rGenius.formatArtist = formatGeniusSegment;
rGenius.formatTitle = formatGeniusSegment;
window.lyricsSources.unshift(rGenius);