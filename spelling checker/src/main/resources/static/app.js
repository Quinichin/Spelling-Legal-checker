pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.js";
if (typeof pdfjsLib.setVerbosityLevel === "function" && pdfjsLib.VerbosityLevel) {
    pdfjsLib.setVerbosityLevel(pdfjsLib.VerbosityLevel.ERRORS);
}

const SPELLING_COLOR = "rgba(255, 235, 59, 0.55)";
const LEGAL_COLOR = "rgba(244, 67, 54, 0.45)";
const OVERLAP_COLOR = "rgba(255, 170, 0, 0.38)";
const OCR_TIMEOUT_MS = 8000;
const DOC_ANALYSIS_TIMEOUT_MS = 45000;
const RENDER_SCALE = 1.2;
const DOCX_PREVIEW_OPTIONS = {
    className: "docx",
    inWrapper: true,
    ignoreWidth: false,
    ignoreHeight: false,
    ignoreFonts: false,
    breakPages: true,
    ignoreLastRenderedPageBreak: true,
    experimental: true,
    trimXmlDeclaration: true,
    useBase64URL: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true
};

let isAnalyzing = false;
let docPreviewBaseHtml = null;
let currentPreviewFileName = "";
let isDownloadingPreview = false;

function getItemRect(item, viewport) {
    const transform = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontHeight = Math.hypot(item.transform[2], item.transform[3]);
    const width = Math.max(item.width * viewport.scale, fontHeight * 0.5);

    return {
        x: transform[4],
        y: transform[5] - fontHeight,
        width: width,
        height: fontHeight
    };
}

function buildPageTextIndex(items, viewport) {
    let fullText = "";
    const segments = [];

    items.forEach((item, index) => {
        if (!item.str) {
            return;
        }

        const start = fullText.length;
        fullText += item.str;
        const end = fullText.length;

        segments.push({
            start,
            end,
            rect: getItemRect(item, viewport),
            text: item.str
        });

        if (index < items.length - 1) {
            fullText += " ";
        }
    });

    return { fullText, segments, lowerText: fullText.toLowerCase() };
}

function normalizeTextForMatch(text) {
    return text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, "")
        .replace(/\s+/g, " ")
        .trim();
}

function normalizeSentenceBoundaries(text) {
    return text.replace(/([.!?])(?=[A-Za-z])/g, "$1 ");
}

const LEGAL_RISK_PHRASES = [
    "waive", "waiver", "give up rights", "class actions", "collective claims", "personal phone",
    "representative proceedings", "punitive damages", "statutory penalties", "injunctive relief",
    "binding arbitration", "private arbitration", "arbitration selected", "resolved exclusively through",
    "waive right to sue", "non-compete", "non-competition", "competing business", "same industry sector",
    "not accept employment", "cannot work for competitors", "delay payment", "withhold compensation",
    "withhold final", "withhold wages", "retain possession", "access credentials", "personal contact devices",
    "surrender", "refuse to return", "available at all times", "at all times during", "public disclosure",
    "reputational damages", "financial liability", "before contacting outside", "internal review before",
    "tracking software", "location records", "device usage data", "reviewed, recorded, archived",
    "may be reviewed, recorded", "liable for all damages", "unlimited liability", "hazardous conditions",
    "not be responsible for incidental", "personal losses", "health-related issues", "damages determined solely",
    "financial damages determined", "without overtime", "overtime pay", "legally required breaks",
    "16 hours per day", "7 days per week", "may not resign", "seek employment elsewhere", "surveillance",
    "file complaints", "without safety equipment", "reports illegal conduct", "terminate without notice",
    "without cause", "immediate termination", "banking records", "without consent",
    "phạt tiền", "phạt vi phạm", "mức phạt", "bồi thường toàn bộ", "không được nghỉ việc", "không được chấm dứt",
    "cấm nghỉ việc", "không được khiếu nại", "không được tố cáo", "không được khởi kiện", "từ bỏ quyền",
    "miễn trừ trách nhiệm", "trọng tài bắt buộc", "giữ hộ chiếu", "giữ giấy tờ tùy thân", "giữ căn cước", "giữ bằng gốc",
    "khấu trừ lương", "giữ lương", "chậm trả lương", "không trả làm thêm giờ", "làm việc 16 giờ", "7 ngày mỗi tuần",
    "không có ngày nghỉ", "theo dõi vị trí", "giám sát điện thoại", "truy cập tài khoản cá nhân", "thu thập dữ liệu cá nhân",
    "không có sự đồng ý", "sa thải ngay lập tức", "chấm dứt không báo trước", "không cần lý do", "điều khoản bất lợi",
];

function splitIntoClauses(text) {
    const clauses = [];
    const normalizedText = normalizeSentenceBoundaries(text);

    normalizedText.split(/\r?\n+/).forEach((block) => {
        const trimmed = block.trim();
        if (!trimmed) {
            return;
        }

        trimmed.split(/(?<=[.!?])\s+/).forEach((sentence) => {
            const clause = sentence.trim();
            if (clause) {
                clauses.push(clause);
            }
        });
    });

    return clauses;
}

function isLegalRiskClause(sentence) {
    const lower = sentence.toLowerCase().trim();

    if (sentence.length < 15) {
        return false;
    }

    if (LEGAL_RISK_PHRASES.some((phrase) => lower.includes(phrase))) {
        return true;
    }

    if (
        lower.includes("penalty") ||
        lower.includes("penalty of $") ||
        lower.includes("fine of $") ||
        lower.includes("without overtime") ||
        lower.includes("without consent") ||
        lower.includes("waives all rights") ||
        lower.includes("not liable")
    ) {
        return true;
    }

    return lower.includes("unlawful") && lower.includes("agreement");
}

function findLegalRisks(text) {
    const legalRisks = new Set();

    splitIntoClauses(text).forEach((clause) => {
        if (isLegalRiskClause(clause)) {
            legalRisks.add(clause);
        }
    });

    return Array.from(legalRisks);
}

async function analyzeLocally(text) {
    const dictionaryIndex = await loadDictionary();
    const spellingErrors = findMisspellings(text, dictionaryIndex);
    const legalRisks = findLegalRisks(text);

    let summary;

    if (spellingErrors.length === 0 && legalRisks.length === 0) {
        summary = "No spelling or legal risk terms detected.";
    } else {
        summary =
            "Found " +
            spellingErrors.length +
            " spelling issue(s) and " +
            legalRisks.length +
            " legal term(s) to review.";
    }

    return {
        spellingErrors, legalRisks, allowedTerms: [], aiRefined: false, summary
    };
}

async function analyzeWithAi(text, spellingCandidates) {
    const response = await fetch("/api/analyze-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            text: text,
            spellingCandidates: spellingCandidates
        })
    });

    if (!response.ok) {
        throw new Error("AI analysis failed");
    }

    return response.json();
}

async function analyzeSpellingWithAiOnly(text) {
    const response = await fetch("/api/analyze-spelling-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
    });

    if (!response.ok) {
        throw new Error("AI spelling analysis failed");
    }

    return response.json();
}

async function analyzeLegalWithAiOnly(text) {
    const response = await fetch("/api/analyze-legal-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
    });

    if (!response.ok) {
        throw new Error("AI legal analysis failed");
    }

    return response.json();
}

async function analyzeWithOcr(file, timeoutMs = OCR_TIMEOUT_MS) {
    const formData = new FormData();
    formData.append("file", file);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch("/api/upload", {
            method: "POST",
            body: formData,
            signal: controller.signal
        });

        if (response.ok) {
            return response.json();
        }
    } catch (error) {
        console.warn("OCR skipped or failed:", error);
    } finally {
        clearTimeout(timeout);
    }

    return null;
}

async function analyzeDocumentWithText(file) {
    const formData = new FormData();
    formData.append("file", file);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DOC_ANALYSIS_TIMEOUT_MS);

    try {
        const response = await fetch("/api/upload-document", {
            method: "POST",
            body: formData,
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error("Document analysis failed");
        }

        return response.json();
    } finally {
        clearTimeout(timeout);
    }
}

function pdfHasTextLayer(pagesData) {
    return pagesData.some((page) => page.pageIndex.segments.length > 0);
}

function mergeRects(rects) {
    if (rects.length === 1) {
        return rects[0];
    }

    const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const lineBreak = Math.abs(last.y - first.y) > first.height * 2;

    if (lineBreak) {
        return {
            x: first.x,
            y: first.y,
            width: first.width,
            height: first.height
        };
    }

    const x1 = Math.min(...sorted.map((r) => r.x));
    const y1 = Math.min(...sorted.map((r) => r.y));
    const x2 = Math.max(...sorted.map((r) => r.x + r.width));
    const y2 = Math.max(...sorted.map((r) => r.y + r.height));

    return {
        x: x1,
        y: y1,
        width: x2 - x1,
        height: y2 - y1
    };
}

function drawHighlights(context, rects, color) {
    if (!rects.length) {
        return;
    }

    context.save();
    context.fillStyle = color;

    rects.forEach((rect) => {
        context.fillRect(rect.x, rect.y, rect.width, rect.height);
    });

    context.restore();
}

function highlightRectsForTerm(pageIndex, term) {
    if (!pageIndex || !term) {
        return [];
    }

    const normalizedTerm = normalizeTextForMatch(term);
    if (!normalizedTerm || normalizedTerm.length < 3) {
        return [];
    }

    const rects = [];
    const seen = new Set();

    function addRect(rect) {
        const key = `${rect.x},${rect.y},${rect.width},${rect.height}`;
        if (!seen.has(key)) {
            seen.add(key);
            rects.push(rect);
        }
    }

    const segments = pageIndex.segments;
    let bestRect = null;
    let bestLength = 0;

    for (let i = 0; i < segments.length; i++) {
        let combined = "";
        const chunk = [];

        for (let j = i; j < segments.length && j < i + 50; j++) {
            const piece = segments[j].text.trim();
            if (!piece) {
                continue;
            }

            chunk.push(segments[j].rect);
            combined = combined ? `${combined} ${piece}` : piece;

            const normalizedCombined = normalizeTextForMatch(combined);
            if (normalizedCombined.includes(normalizedTerm)) {
                const matchLength = normalizedCombined.length;

                if (!bestRect || matchLength < bestLength) {
                    bestLength = matchLength;
                    bestRect = mergeRects(chunk);
                }

                break;
            }

            if (normalizedCombined.length > normalizedTerm.length + 60) {
                break;
            }
        }
    }

    if (bestRect) {
        addRect(bestRect);
    }

    return rects;
}

function highlightLegalClause(pageIndex, clause) {
    const fullClause = highlightRectsForTerm(pageIndex, clause);

    if (fullClause.length) {
        return fullClause;
    }

    const normalized = normalizeTextForMatch(clause);
    const tokens = (normalized.match(/\p{L}{4,}/gu) || [])
        .map((t) => t.toLowerCase())
        .filter(
            (t) =>
                ![
                    "shall",
                    "agreement",
                    "agreementis",
                    "consulting",
                    "consultant",
                    "company",
                    "agreement",
                    "section",
                    "clause",
                    "contract",
                    "during",
                    "within"
                ].includes(t)
        );

    const unique = Array.from(new Set(tokens));
    unique.sort((a, b) => b.length - a.length);
    const picked = unique.slice(0, 2);
    const tokenRects = [];

    picked.forEach((tok) => {
        tokenRects.push(...highlightRectsForTerm(pageIndex, tok));
    });

    if (tokenRects.length > 0) {
        const sortedByY = [...tokenRects].sort((a, b) => a.y - b.y);
        const anchor = sortedByY[0];
        const band = Math.max(18, anchor.height * 4);
        const near = tokenRects.filter((r) => Math.abs(r.y - anchor.y) <= band);
        const deduped = dedupeOverlappingRects(near);

        if (deduped.length > 3) {

        } else if (deduped.length > 0) {
            return deduped;
        }
    }

    const lower = clause.toLowerCase();
    let bestPhrase = null;

    LEGAL_RISK_PHRASES.forEach((phrase) => {
        if (phrase.length >= 8 && lower.includes(phrase)) {
            if (!bestPhrase || phrase.length > bestPhrase.length) {
                bestPhrase = phrase;
            }
        }
    });

    if (bestPhrase) {
        return highlightRectsForTerm(pageIndex, bestPhrase);
    }

    return [];
}

function textContainsPhrase(haystack, phrase) {
    return normalizeTextForMatch(haystack).includes(normalizeTextForMatch(phrase));
}

function clausesPresentInText(clauses, documentText) {
    const seen = new Set();
    const result = [];

    function addClause(clause) {
        const trimmed = clause.trim();

        if (!trimmed) {
            return;
        }

        const key = normalizeTextForMatch(trimmed);

        if (seen.has(key)) {
            return;
        }

        if (textContainsPhrase(documentText, trimmed)) {
            seen.add(key);
            result.push(trimmed);
            return;
        }

        const lower = trimmed.toLowerCase();

        for (const phrase of LEGAL_RISK_PHRASES) {
            if (phrase.length >= 8 && lower.includes(phrase) && textContainsPhrase(documentText, phrase)) {
                seen.add(key);
                result.push(trimmed);
                return;
            }
        }
    }

    (clauses || []).forEach((clause) => {
        addClause(clause);
    });

    return result;
}

function mergeLegalTermsForHighlight(localTerms, aiTerms, documentText) {
    return clausesPresentInText(
        [...(localTerms || []), ...(aiTerms || [])],
        documentText
    );
}

function termsForHighlight(localTerms, refinedTerms, documentText, aiRefined) {
    if (aiRefined) {
        return termsPresentInText(refinedTerms, documentText);
    }

    return termsPresentInText(localTerms, documentText);
}

function termsPresentInText(terms, text) {
    const seen = new Set();
    const result = [];

    (terms || []).forEach((term) => {
        const normalized = term.trim();

        if (!normalized) {
            return;
        }

        const key = normalizeTextForMatch(normalized);

        if (seen.has(key) || !textContainsPhrase(text, normalized)) {
            return;
        }

        seen.add(key);
        result.push(normalized);
    });

    return result;
}

function rectsOverlap(a, b) {
    return !(
        a.x + a.width < b.x ||
        b.x + b.width < a.x ||
        a.y + a.height < b.y ||
        b.y + b.height < a.y
    );
}

function rectsSignificantlyOverlap(a, b) {
    if (!rectsOverlap(a, b)) {
        return false;
    }

    const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    const overlapArea = Math.max(0, overlapX) * Math.max(0, overlapY);
    const minArea = Math.min(a.width * a.height, b.width * b.height);

    return minArea > 0 && overlapArea / minArea > 0.25;
}

function dedupeOverlappingRects(rects) {
    if (rects.length <= 1) {
        return rects;
    }

    const merged = [];
    const used = new Array(rects.length).fill(false);

    for (let i = 0; i < rects.length; i++) {
        if (used[i]) {
            continue;
        }

        let current = { ...rects[i] };
        used[i] = true;

        for (let j = i + 1; j < rects.length; j++) {
            if (used[j] || !rectsSignificantlyOverlap(current, rects[j])) {
                continue;
            }

            current = mergeRects([current, rects[j]]);
            used[j] = true;
        }
        merged.push(current);
    }

    return merged;
}

function dedupeLegalTerms(terms) {
    const sorted = [...(terms || [])].sort((a, b) => b.length - a.length);
    const kept = [];

    sorted.forEach((term) => {
        const normalized = normalizeTextForMatch(term);

        if (!normalized) {
            return;
        }

        const duplicate = kept.some((existing) => {
            const existingNorm = normalizeTextForMatch(existing);
            return (
                existingNorm.includes(normalized) ||
                normalized.includes(existingNorm)
            );
        });

        if (!duplicate) {
            kept.push(term);
        }
    });

    return kept;
}

function collectHighlights(pageIndex, spellingTerms, legalTerms) {
    let spellingRects = [];
    let legalRects = [];
    let overlapRects = [];

    dedupeLegalTerms(legalTerms).forEach((term) => {
        legalRects.push(...highlightLegalClause(pageIndex, term));
    });

    legalRects = dedupeOverlappingRects(legalRects);

    spellingTerms.forEach((term) => {
        spellingRects.push(...highlightRectsForTerm(pageIndex, term));
    });

    spellingRects = dedupeOverlappingRects(spellingRects);
    spellingRects.forEach((spellRect) => {
        legalRects.forEach((legalRect) => {
            if (rectsOverlap(spellRect, legalRect)) {
                overlapRects.push(
                    mergeRects([spellRect, legalRect])
                );
            }
        });
    });

    overlapRects = dedupeOverlappingRects(overlapRects);
    return { spellingRects, legalRects, overlapRects };
}

async function loadPageData(pdf, pageNum) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: RENDER_SCALE });
    const textContent = await page.getTextContent();
    const pageIndex = buildPageTextIndex(textContent.items, viewport);
    return { page, viewport, pageIndex };
}

async function renderPage(pageData, container, spellingTerms, legalTerms) {
    const { page, viewport, pageIndex } = pageData;
    const wrapper = document.createElement("div");
    wrapper.className = "pdf-page-wrapper";

    const canvas = document.createElement("canvas");
    canvas.className = "pdf-page";

    const context = canvas.getContext("2d");
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    wrapper.appendChild(canvas);
    container.appendChild(wrapper);

    const { spellingRects, legalRects, overlapRects } = collectHighlights(
        pageIndex,
        spellingTerms,
        legalTerms
    );

    await page.render({
        canvasContext: context,
        viewport: viewport
    }).promise;

    drawHighlights(context, spellingRects, SPELLING_COLOR);
    drawHighlights(context, legalRects, LEGAL_COLOR);
    drawHighlights(context, overlapRects, OVERLAP_COLOR);
}

async function renderAllPages(pdf, container, spellingTerms, legalTerms) {
    container.innerHTML = "";

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        const pageData = await loadPageData(pdf, pageNum);
        await renderPage(pageData, container, spellingTerms, legalTerms);
    }
}

function showSummary(analysis) {
    const summary = document.getElementById("analysis-summary");
    const spelling = analysis.spellingErrors || [];
    const legal = analysis.legalRisks || [];
    const violations = analysis.legalViolations || [];
    const allowed = analysis.allowedTerms || [];

    let spellingHtml = "";
    let legalHtml = "";

    if (spelling.length > 0) {
        spellingHtml = spelling.map(s => `
            <div class="spelling-error-box">

                <span class="warning-icon">✏️</span>
                Phát hiện lỗi chính tả

                <p>
                    <strong>Từ sai:</strong>
                    ${s.original}
                </p>

                <p>
                    <strong>Đề xuất:</strong>
                    ${s.correction}
                </p>

                <p>
                    <strong>Sửa:</strong>
                    ${s.original} → ${s.correction}
                </p>

            </div>
        `).join("");
    }

    if (violations.length > 0) {

        legalHtml = violations.map(v => `
            <div class="legal-violation-box">

                <span class="warning-icon">⚠</span>
                Phát hiện vi phạm

                <p>
                    <strong>Điều khoản:</strong>
                    ${v.clause}
                </p>

                <p>
                    <strong>Loại vi phạm:</strong>
                    ${v.violationType}
                </p>

                <p>
                    <strong>Cơ sở pháp lý:</strong>
                    ${v.article} - ${v.law}
                </p>

                <p>
                    <strong>Lý do:</strong>
                    ${v.reason}
                </p>

            </div>
        `).join("");
    }

    summary.innerHTML = `
        <p>
            <strong>
                ${analysis.summary || "Analysis complete."}
            </strong>
        </p>

        <p>
            <span class="legend spelling"></span>
            Spelling:
            ${spelling.length ? spelling.map(s => `${s.original} → ${s.correction}`).join(", ") : "none"}
        </p>

        <p>
            <span class="legend legal"></span>
            Legal terms:
            ${legal.length ? legal.join(", ") : "none"}
        </p>

        ${legalHtml}
    `;

    enablePreviewDownload();
}

function getDownloadBaseName() {
    const fileName = currentPreviewFileName || "highlighted-document";
    const base = fileName.replace(/\.[^.]+$/, "");
    return `${base}-highlighted`;
}

function enablePreviewDownload() {
    const actions = document.getElementById("preview-actions");
    const container = document.getElementById("pdf-container");

    if (!actions || !container || !container.children.length) {
        return;
    }

    actions.hidden = false;
}

function hidePreviewDownload() {
    const actions = document.getElementById("preview-actions");

    if (actions) {
        actions.hidden = true;
    }
}

function setDownloadButtonState(active, label = "Download Highlighted Preview") {
    const button = document.getElementById("downloadPreviewBtn");

    if (button) {
        button.disabled = active;
        button.textContent = label;
    }
}

function savePdfFromCanvasImages(images, fileName) {
    if (!window.jspdf?.jsPDF) {
        throw new Error("PDF export library is unavailable.");
    }

    const { jsPDF } = window.jspdf;
    let pdf = null;

    images.forEach((image, index) => {
        if (index === 0) {
            pdf = new jsPDF({
                orientation: image.width >= image.height ? "landscape" : "portrait",
                unit: "px",
                format: [image.width, image.height]
            });
        } else {
            pdf.addPage([image.width, image.height], image.width >= image.height ? "landscape" : "portrait");
        }

        pdf.addImage(image.dataUrl, "JPEG", 0, 0, image.width, image.height, undefined, "FAST");
    });

    pdf.save(`${fileName}.pdf`);
}

async function downloadCanvasPreview(container, fileName) {
    const canvases = container.querySelectorAll("canvas.pdf-page");

    if (!canvases.length) {
        return false;
    }

    const images = Array.from(canvases).map((canvas) => ({
        dataUrl: canvas.toDataURL("image/jpeg", 0.92),
        width: canvas.width,
        height: canvas.height
    }));

    savePdfFromCanvasImages(images, fileName);
    return true;
}

async function downloadHtmlPreview(container, fileName) {
    const preview = container.querySelector(".doc-preview, .pdf-page-wrapper");

    if (!preview || typeof html2canvas !== "function") {
        return false;
    }

    const canvas = await html2canvas(preview, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false
    });

    if (!window.jspdf?.jsPDF) {
        throw new Error("PDF export library is unavailable.");
    }

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("p", "pt", "a4");
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgData = canvas.toDataURL("image/jpeg", 0.92);
    const imgWidth = pageWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, "JPEG", 0, position, imgWidth, imgHeight, undefined, "FAST");
    heightLeft -= pageHeight;

    while (heightLeft > 0) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(imgData, "JPEG", 0, position, imgWidth, imgHeight, undefined, "FAST");
        heightLeft -= pageHeight;
    }

    pdf.save(`${fileName}.pdf`);
    return true;
}

async function downloadHighlightedPreview() {
    if (isDownloadingPreview) {
        return;
    }

    const container = document.getElementById("pdf-container");

    if (!container || !container.children.length) {
        alert("No highlighted preview is available to download yet.");
        return;
    }

    isDownloadingPreview = true;
    setDownloadButtonState(true, "Preparing download...");

    try {
        const fileName = getDownloadBaseName();
        const downloadedCanvas = await downloadCanvasPreview(container, fileName);

        if (!downloadedCanvas) {
            const downloadedHtml = await downloadHtmlPreview(container, fileName);

            if (!downloadedHtml) {
                throw new Error("Could not capture the highlighted preview.");
            }
        }
    } catch (error) {
        console.error("Download failed:", error);
        alert("Could not download the highlighted preview. Please try again.");
    } finally {
        isDownloadingPreview = false;
        setDownloadButtonState(false);
    }
}

function escapeHtml(text) {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

function normalizeForAccentInsensitiveMatch(text) {
    return (text || "").toLowerCase();
}

function findAccentInsensitiveRanges(text, term) {
    const normalizedTextChars = [];
    const normalizedToOriginalIndex = [];

    for (let i = 0; i < text.length; i++) {
        const normalizedChar = normalizeForAccentInsensitiveMatch(text[i]);

        for (let j = 0; j < normalizedChar.length; j++) {
            normalizedTextChars.push(normalizedChar[j]);
            normalizedToOriginalIndex.push(i);
        }
    }

    const normalizedText = normalizedTextChars.join("");
    const normalizedTerm = normalizeForAccentInsensitiveMatch(term.trim());

    if (!normalizedTerm) {
        return [];
    }

    const ranges = [];
    let searchFrom = 0;

    while (searchFrom < normalizedText.length) {
        const idx = normalizedText.indexOf(normalizedTerm, searchFrom);

        if (idx === -1) {
            break;
        }

        const start = normalizedToOriginalIndex[idx];
        const end = normalizedToOriginalIndex[idx + normalizedTerm.length - 1] + 1;

        if (typeof start === "number" && typeof end === "number" && end > start) {
            ranges.push({ start, end });
        }

        searchFrom = idx + normalizedTerm.length;
    }

    return ranges;
}

function applyMarkedRanges(text, ranges, className) {
    if (!ranges.length) {
        return text;
    }

    let cursor = 0;
    let html = "";

    ranges
        .sort((a, b) => a.start - b.start || a.end - b.end)
        .forEach((range) => {
            if (range.start < cursor) {
                return;
            }

            html += text.slice(cursor, range.start);
            html += `<mark class="${className}">${text.slice(range.start, range.end)}</mark>`;
            cursor = range.end;
        });

    html += text.slice(cursor);
    return html;
}

function wrapAccentInsensitive(segment, term, className) {
    const ranges = findAccentInsensitiveRanges(segment, term);
    return applyMarkedRanges(segment, ranges, className);
}

function wrapTermsWithTag(text, terms, className) {
    let result = text;

    const sorted = [...(terms || [])]
        .map((term) => typeof term === 'string' ? term.trim() : term)
        .filter((term) => typeof term === 'string' && term.length > 0)
        .sort((a, b) => b.length - a.length);

    sorted.forEach((term) => {
        result = result
            .split(/(<[^>]+>)/g)
            .map((segment) => {
                if (segment.startsWith("<") && segment.endsWith(">")) {
                    return segment;
                }
                return wrapAccentInsensitive(segment, term, className);
            })
            .join("");
    });

    return result;
}

function canRenderStructuredDocx(file) {
    return getFileExtension(file) === ".docx" && typeof docx !== "undefined" && typeof docx.renderAsync === "function";
}

async function renderDocxPreview(container, file) {
    const arrayBuffer = await file.arrayBuffer();

    container.innerHTML = "";
    docPreviewBaseHtml = null;

    const wrapper = document.createElement("div");
    wrapper.className = "pdf-page-wrapper doc-preview";

    const styleContainer = document.createElement("div");
    styleContainer.className = "docx-preview-styles";
    styleContainer.setAttribute("aria-hidden", "true");

    const contentContainer = document.createElement("div");
    contentContainer.className = "doc-content docx-preview-body";

    wrapper.appendChild(styleContainer);
    wrapper.appendChild(contentContainer);
    container.appendChild(wrapper);

    await docx.renderAsync(arrayBuffer, contentContainer, styleContainer, DOCX_PREVIEW_OPTIONS);
    docPreviewBaseHtml = contentContainer.innerHTML;

    return contentContainer;
}

function getHighlightableTextNodes(root) {
    const nodes = [];
    const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT,
        {
            acceptNode(node) {
                if (!node.nodeValue || node.nodeValue.length === 0) {
                    return NodeFilter.FILTER_REJECT;
                }

                const parent = node.parentElement;

                if (!parent || parent.closest("mark")) {
                    return NodeFilter.FILTER_REJECT;
                }

                return NodeFilter.FILTER_ACCEPT;
            }
        }
    );

    let current = walker.nextNode();

    while (current) {
        nodes.push(current);
        current = walker.nextNode();
    }

    return nodes;
}

function buildTextNodeIndex(textNodes) {
    let fullText = "";
    const nodeMap = [];

    textNodes.forEach((node) => {
        const text = node.textContent;

        for (let offset = 0; offset < text.length; offset++) {
            nodeMap.push({ node, offset });
        }

        fullText += text;
    });

    return { fullText, nodeMap };
}

function wrapTextNodeRange(nodeMap, start, end, className) {
    if (start >= end || start < 0 || end > nodeMap.length) {
        return;
    }

    const startEntry = nodeMap[start];
    const endEntry = nodeMap[end - 1];
    const range = document.createRange();

    range.setStart(startEntry.node, startEntry.offset);
    range.setEnd(endEntry.node, endEntry.offset + 1);

    const mark = document.createElement("mark");
    mark.className = className;

    try {
        const contents = range.extractContents();
        mark.appendChild(contents);
        range.insertNode(mark);
    } catch (error) {
        console.warn("Could not highlight range:", error);
    }
}

function highlightTermsInElement(root, terms, className) {
    const sorted = [...(terms || [])]
        .map((term) => typeof term === "string" ? term.trim() : term)
        .filter((term) => typeof term === "string" && term.length > 0)
        .sort((a, b) => b.length - a.length);

    sorted.forEach((term) => {
        const textNodes = getHighlightableTextNodes(root);
        const { fullText, nodeMap } = buildTextNodeIndex(textNodes);
        const ranges = findAccentInsensitiveRanges(fullText, term);

        ranges
            .sort((a, b) => b.start - a.start || b.end - a.end)
            .forEach((range) => wrapTextNodeRange(nodeMap, range.start, range.end, className));
    });
}

function applyDocHighlightsToPreview(container, spellingTerms, legalTerms) {
    const contentEl = container.querySelector(".doc-content");

    if (!contentEl || !docPreviewBaseHtml) {
        return false;
    }

    contentEl.innerHTML = docPreviewBaseHtml;
    highlightTermsInElement(contentEl, legalTerms, "legal-highlight");
    highlightTermsInElement(contentEl, spellingTerms, "spelling-highlight");

    return true;
}

function renderDocHighlights(container, text, spellingTerms, legalTerms) {
    docPreviewBaseHtml = null;

    const escaped = escapeHtml(text || "");
    const legalMarked = wrapTermsWithTag(escaped, legalTerms, "legal-highlight");
    const spellingMarked = wrapTermsWithTag(legalMarked, spellingTerms, "spelling-highlight");

    container.innerHTML = `
        <div class="pdf-page-wrapper doc-preview">
            <div class="doc-content">${spellingMarked.replace(/\r?\n/g, "<br>")}</div>
        </div>
    `;
}

function renderWordHighlights(container, text, spellingTerms, legalTerms) {
    if (applyDocHighlightsToPreview(container, spellingTerms, legalTerms)) {
        return;
    }

    renderDocHighlights(container, text, spellingTerms, legalTerms);
}

function buildAiSummary(spellingCount, legalCount, aiSpellingUsed,
    aiLegalUsed, allowedCount, spellingStatus = "", legalStatus = "") {

    if (spellingCount === 0 && legalCount === 0) {
        if (!aiSpellingUsed || !aiLegalUsed) {
            const details = [spellingStatus, legalStatus].filter(Boolean).join(" | ");
            return details || "AI analysis unavailable. Please check AI settings/API token.";
        }

        return "No spelling or legal issues found (AI-reviewed).";
    }

    let summary = `Found ${spellingCount} spelling issue(s) and ${legalCount} legal term(s) to review.`;

    if (aiSpellingUsed && allowedCount > 0) {
        summary += ` AI ignored ${allowedCount} valid name/technical term(s).`;
    }

    if (!aiSpellingUsed || !aiLegalUsed) {
        summary += " Some AI checks were unavailable.";
        const details = [spellingStatus, legalStatus].filter(Boolean).join(" | ");

        if (details) {
            summary += " " + details;
        }
    }

    return summary;
}

function setStatus(message) {
    document.getElementById("analysis-summary").textContent = message;
}

function setAnalyzing(active) {
    isAnalyzing = active;
    const button = document.querySelector("button");

    if (button) {
        button.disabled = active;
        button.textContent = active ? "Analyzing..." : "Analyze Paper";
    }
}

function isInsideLegalRegion(rect, legalRects) {
    return legalRects.some((legal) =>
        rect.x >= legal.x &&
        rect.y >= legal.y &&
        rect.x + rect.width <= legal.x + legal.width &&
        rect.y + rect.height <= legal.y + legal.height
    );
}

function getFileExtension(file) {
    const name = (file?.name || "").toLowerCase();
    const lastDot = name.lastIndexOf(".");
    return lastDot >= 0 ? name.slice(lastDot) : "";
}

async function analyzeWordDocument(file, container) {
    docPreviewBaseHtml = null;
    const useStructuredPreview = canRenderStructuredDocx(file);

    setStatus(useStructuredPreview ? "Loading document preview..." : "Extracting text from document...");

    const previewPromise = useStructuredPreview
        ? renderDocxPreview(container, file).catch((error) => {
            console.warn("DOCX preview rendering failed, falling back to plain text:", error);
            docPreviewBaseHtml = null;
            return null;
        })
        : Promise.resolve(null);

    const payload = await analyzeDocumentWithText(file);
    await previewPromise;

    if (!payload) {
        throw new Error("Word document analysis timed out or failed.");
    }

    const extractedText = payload.extractedText || "";

    if (!extractedText.trim()) {
        throw new Error("No readable text found in document.");
    }

    if (!docPreviewBaseHtml) {
        renderDocHighlights(container, extractedText, [], []);
    }

    setStatus("AI checking misspellings...");
    let spellingResult = { spellingErrors: [], allowedTerms: [], aiRefined: false };

    try {
        spellingResult = await analyzeSpellingWithAiOnly(extractedText);
    } catch (error) {
        console.warn("AI spelling check failed:", error);
    }

    const spellingErrorObjects = spellingResult.spellingErrors || [];
    const spellingTerms = spellingErrorObjects.map((err) =>
        typeof err === 'string' ? err : err.original
    ).filter(Boolean);

    renderWordHighlights(container, extractedText, spellingTerms, []);
    setStatus("AI checking illegal terms...");
    let legalResult = { legalRisks: [], legalViolations: [], aiRefined: false };

    try {
        legalResult = await analyzeLegalWithAiOnly(extractedText);
    } catch (error) {
        console.warn("AI legal check failed:", error);
    }

    const legalTerms = dedupeLegalTerms(legalResult.legalRisks || []);
    renderWordHighlights(container, extractedText, spellingTerms, legalTerms);

    const finalAnalysis = {
        spellingErrors: spellingErrorObjects,
        legalRisks: legalTerms,
        legalViolations: legalResult.legalViolations || [],
        allowedTerms: spellingResult.allowedTerms || [],
        aiRefined: (spellingResult.aiRefined && legalResult.aiRefined) || false,
        summary: buildAiSummary(
            spellingTerms.length,
            legalTerms.length,
            spellingResult.aiRefined || false,
            legalResult.aiRefined || false,
            (spellingResult.allowedTerms || []).length,
            spellingResult.summary || "",
            legalResult.summary || ""
        )
    };

    showSummary(finalAnalysis);
}

async function uploadDocument() {
    if (isAnalyzing) {
        return;
    }

    const fileInput = document.getElementById("pdfFile");
    const file = fileInput.files[0];

    if (!file) {
        alert("Please upload a PDF, DOCX, or DOC file.");
        return;
    }

    const container = document.getElementById("pdf-container");
    container.innerHTML = "";
    hidePreviewDownload();
    currentPreviewFileName = file.name || "highlighted-document";
    setAnalyzing(true);

    const extension = getFileExtension(file);
    const isPdf = extension === ".pdf";
    const isDocx = extension === ".docx";
    const isDoc = extension === ".doc";

    if (!isPdf && !isDocx && !isDoc) {
        alert("Unsupported file type. Please upload PDF, DOCX, or DOC.");
        setAnalyzing(false);
        return;
    }

    setStatus(isPdf ? "Loading PDF..." : "Loading document...");

    try {
        if (!isPdf) {
            await analyzeWordDocument(file, container);
            return;
        }

        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const pagesData = await Promise.all(
            Array.from({ length: pdf.numPages }, (_, index) =>
                loadPageData(pdf, index + 1)
            )
        );

        const pdfText = pagesData.map((p) => p.pageIndex.fullText).join("\n");

        if (pdfHasTextLayer(pagesData)) {
            await renderAllPages(pdf, container, [], []);
            setStatus("AI checking misspellings...");
            let spellingResult = { spellingErrors: [], allowedTerms: [], aiRefined: false };

            try {
                spellingResult = await analyzeSpellingWithAiOnly(pdfText);
            } catch (error) {
                console.warn("AI spelling check failed:", error);
            }

            const spellingErrorObjects = spellingResult.spellingErrors || [];
            const spellingTerms = spellingErrorObjects.map((err) =>
                typeof err === 'string' ? err : err.original
            ).filter(Boolean);

            await renderAllPages(pdf, container, spellingTerms, []);
            setStatus("AI checking illegal terms...");
            let legalResult = { legalRisks: [], aiRefined: false };

            try {
                legalResult = await analyzeLegalWithAiOnly(pdfText);
            } catch (error) {
                console.warn("AI legal check failed:", error);
            }

            const legalTerms = dedupeLegalTerms(legalResult.legalRisks || []);
            await renderAllPages(pdf, container, spellingTerms, legalTerms);

            showSummary({
                spellingErrors: spellingErrorObjects,
                legalRisks: legalTerms,
                legalViolations: legalResult.legalViolations || [],
                allowedTerms: spellingResult.allowedTerms || [],
                aiRefined: (spellingResult.aiRefined && legalResult.aiRefined) || false,
                summary: buildAiSummary(
                    spellingTerms.length,
                    legalTerms.length,
                    spellingResult.aiRefined || false,
                    legalResult.aiRefined || false,
                    (spellingResult.allowedTerms || []).length,
                    spellingResult.summary || "",
                    legalResult.summary || ""
                )
            });
        } else {
            setStatus("No selectable text — extracting text for AI...");
            const payload = await analyzeDocumentWithText(file);
            const extractedText = payload?.extractedText || "";

            if (!extractedText.trim()) {
                showSummary({
                    spellingErrors: [],
                    legalRisks: [],
                    allowedTerms: [],
                    aiRefined: false,
                    summary: "No readable text found. Use a text-based PDF for reliable highlights."
                });

                await renderAllPages(pdf, container, [], []);
                return;
            }

            setStatus("AI checking misspellings...");
            let spellingResult = { spellingErrors: [], allowedTerms: [], aiRefined: false };

            try {
                spellingResult = await analyzeSpellingWithAiOnly(extractedText);
            } catch (error) {
                console.warn("AI spelling check failed:", error);
            }

            const spellingErrorObjects = spellingResult.spellingErrors || [];
            const spellingTerms = spellingErrorObjects.map((err) =>
                typeof err === 'string' ? err : err.original
            ).filter(Boolean);

            setStatus("AI checking illegal terms...");
            let legalResult = { legalRisks: [], aiRefined: false };

            try {
                legalResult = await analyzeLegalWithAiOnly(extractedText);
            } catch (error) {
                console.warn("AI legal check failed:", error);
            }

            const legalTerms = dedupeLegalTerms(legalResult.legalRisks || []);
            await renderAllPages(pdf, container, spellingTerms, legalTerms);

            showSummary({
                spellingErrors: spellingTerms,
                legalRisks: legalTerms,
                allowedTerms: spellingResult.allowedTerms || [],
                aiRefined: (spellingResult.aiRefined && legalResult.aiRefined) || false,
                summary:
                    buildAiSummary(
                        spellingTerms.length,
                        legalTerms.length,
                        spellingResult.aiRefined || false,
                        legalResult.aiRefined || false,
                        (spellingResult.allowedTerms || []).length,
                        spellingResult.summary || "",
                        legalResult.summary || ""
                    ) +
                    " This PDF has no selectable text, so highlights may be less precise."
            });
        }
    } finally {
        setAnalyzing(false);
    }
}

function showAnalysisBoxes(spellingData, legalData) {
    if (spellingData) {
        document.getElementById("spelling-box").innerHTML = `
            <div class="spelling-suggestion">
                <span class="wrong-word">${spellingData.original}</span> 
                &rarr; 
                <span class="correct-word" onclick="replaceWord('${spellingData.suggestion}')">${spellingData.suggestion}</span>
            </div>
        `;
    }

    if (legalData) {
        document.getElementById("legal-box").innerHTML = `
            <div class="legal-violation">
                <h5>Phát hiện vi phạm: "${legalData.text}"</h5>
                <p><strong>Loại vi phạm:</strong> ${legalData.violationType}</p>
                <p><strong>Cơ sở pháp lý:</strong> ${legalData.article} - ${legalData.law}</p>
                <p><strong>Lý do:</strong> ${legalData.reason}</p>
            </div>
        `;
    }
}
