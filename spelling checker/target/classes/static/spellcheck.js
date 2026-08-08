const IGNORE_WORDS = new Set([
    "i", "a", "an", "am", "as", "at", "be", "by", "do", "go", "he", "if", "in",
    "is", "it", "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we"
]);

const SPLIT_STOP_WORDS = new Set([
    "a", "an", "am", "as", "at", "be", "by", "do", "go", "he", "if", "in", "is", "it",
    "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we", "the", "for",
    "not", "but", "are", "was", "were", "has", "had", "have", "this", "that", "these",
    "those", "with", "from", "they", "you", "her", "his", "our", "she", "him", "who",
    "how", "why", "when", "where", "what", "which", "there", "here", "then", "than",
    "them", "into", "also", "just", "only", "very", "such", "some", "can", "will",
    "now", "about", "after", "before", "else", "well", "far", "see", "and", "any"
]);

const SPLIT_PREFIXES = new Set([
    "re", "un", "pre", "non", "anti", "co", "de", "mis", "over", "under", "out", "up"
]);

const SPLIT_FALSE_POSITIVE_MERGES = new Set([
    "herewith", "seethe", "aswell", "mein", "fora", "orless", "hadit", "iwas",
    "termas", "becalled", "inwheel", "andre", "andis", "itas", "andas", "asocial",
    "init", "toit", "aneed", "tobe", "aplace", "outbooks", "latera"
]);

const MIN_SPLIT_MERGED_LENGTH = 7;

const MIN_QUANTIFIER_NOUN_LENGTH = 7;

const QUANTIFIERS = new Set([
    "many", "more", "several", "few", "some", "two", "three", "four", "five",
    "six", "seven", "eight", "nine", "ten", "both", "all", "these", "those",
    "other", "each", "every", "numerous", "multiple"
]);

const MIN_WORD_LENGTH = 4;
let dictionaryIndexPromise = null;

function loadWordSet(url) {
    return fetch(url).then((response) => {
        if (!response.ok) {
            throw new Error("Could not load dictionary: " + url);
        }

        return response.text();
    }).then((text) => {
        const words = new Set();

        text.split(/\r?\n/).forEach((line) => {
            const word = line.trim().toLowerCase();

            if (word) {
                words.add(word);
            }
        });

        return words;
    });
}

function buildDictionaryIndex(wordSet) {
    const byLength = new Map();

    wordSet.forEach((word) => {
        const length = word.length;

        if (!byLength.has(length)) {
            byLength.set(length, []);
        }

        byLength.get(length).push(word);
    });

    return { words: wordSet, byLength };
}

function loadDictionary() {
    if (!dictionaryIndexPromise) {
        dictionaryIndexPromise = Promise.all([
            loadWordSet("/dictionary-en.txt"),
            loadWordSet("/dictionary-extra.txt")
        ]).then(([main, extra]) => {
            extra.forEach((word) => main.add(word));
            return buildDictionaryIndex(main);
        });
    }

    return dictionaryIndexPromise;
}

function levenshtein(a, b) {
    const rows = a.length + 1;
    const cols = b.length + 1;
    const matrix = Array.from({ length: rows }, () => new Array(cols).fill(0));

    for (let i = 0; i < rows; i++) {
        matrix[i][0] = i;
    }

    for (let j = 0; j < cols; j++) {
        matrix[0][j] = j;
    }

    for (let i = 1; i < rows; i++) {
        for (let j = 1; j < cols; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;

            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + cost
            );
        }
    }

    return matrix[rows - 1][cols - 1];
}

function commonPrefixLength(a, b) {
    let length = 0;

    while (length < a.length && length < b.length && a[length] === b[length]) {
        length++;
    }

    return length;
}

function getCandidates(word, index) {
    const candidates = [];

    for (let length = word.length - 1; length <= word.length + 1; length++) {
        const bucket = index.byLength.get(length);

        if (bucket) {
            candidates.push(...bucket);
        }
    }

    return candidates;
}

function isValidWord(word, index) {
    if (index.words.has(word)) {
        return true;
    }

    if (word.endsWith("'s")) {
        const base = word.slice(0, -2);

        if (index.words.has(base)) {
            return true;
        }
    }

    if (word.endsWith("s") && word.length > 3 && index.words.has(word.slice(0, -1))) {
        return true;
    }

    if (word.endsWith("es") && word.length > 4 && index.words.has(word.slice(0, -2))) {
        return true;
    }

    if (word.endsWith("ies") && word.length > 4) {
        const base = word.slice(0, -3) + "y";

        if (index.words.has(base)) {
            return true;
        }
    }

    if (word.endsWith("ed") && word.length > 4 && index.words.has(word.slice(0, -2))) {
        return true;
    }

    if (word.endsWith("ing") && word.length > 5 && index.words.has(word.slice(0, -3))) {
        return true;
    }

    return false;
}

function looksLikeChemicalFormula(word) {
    if (!/[A-Z]/.test(word)) {
        return false;
    }

    return /^(\(?[A-Z][a-z]?\d*\)?)+\d*$/.test(word);
}

function shouldSkipToken(word) {
    const normalized = word.toLowerCase();

    if (normalized.length <= 1 || IGNORE_WORDS.has(normalized)) {
        return true;
    }

    if (/\d/.test(word)) {
        return true;
    }

    if (normalized.includes(".") || normalized.includes("/") || normalized.includes("@")) {
        return true;
    }

    return looksLikeChemicalFormula(word);
}

function isLikelyTypo(word, index) {
    if (word.length < MIN_WORD_LENGTH) {
        return false;
    }

    let bestSuggestion = null;
    let bestScore = -1;

    for (const entry of getCandidates(word, index)) {
        if (entry.charAt(0) !== word.charAt(0)) {
            continue;
        }

        const distance = levenshtein(word, entry);
        if (distance !== 1 || entry.length !== word.length) {
            continue;
        }

        const prefix = commonPrefixLength(word, entry);
        const score = prefix * 10 + entry.length;

        if (score > bestScore) {
            bestScore = score;
            bestSuggestion = entry;
        }
    }

    if (!bestSuggestion) {
        return false;
    }

    return (
        commonPrefixLength(word, bestSuggestion) >= 1 &&
        bestSuggestion.length >= word.length
    );
}

function isProperNoun(word) {
    return /^[A-Z][a-z]+$/.test(word);
}

function isPdfFragment(word, allWords) {
    return allWords.some(
        (other) =>
            other !== word &&
            other.length > word.length + 1 &&
            other.startsWith(word)
    );
}

function isLikelyPdfSplit(first, second, merged, index) {
    if (merged.length < MIN_SPLIT_MERGED_LENGTH || !isValidWord(merged, index)) {
        return false;
    }

    if (SPLIT_FALSE_POSITIVE_MERGES.has(merged)) {
        return false;
    }

    if (SPLIT_STOP_WORDS.has(second)) {
        return false;
    }

    if (SPLIT_STOP_WORDS.has(first) && !SPLIT_PREFIXES.has(first)) {
        return false;
    }

    if (SPLIT_PREFIXES.has(first)) {
        return second.length >= 3;
    }

    return first.length >= 3 && second.length >= 3;
}

function findSplitWordErrors(normalizedWords, index) {
    const found = new Set();

    for (let i = 0; i < normalizedWords.length - 1; i++) {
        const first = normalizedWords[i];
        const second = normalizedWords[i + 1];
        const merged = first + second;

        if (!isLikelyPdfSplit(first, second, merged, index)) {
            continue;
        }

        if (isValidWord(first, index) && isValidWord(second, index)) {
            found.add(first + " " + second);
        }
    }

    return found;
}

function findInfinitiveErrors(text) {
    const found = new Set();
    const pattern = /\bi\s+(what|which|whom|when|where|why)\s+to\b/gi;
    let match;

    while ((match = pattern.exec(text)) !== null) {
        found.add(match[1].toLowerCase());
    }

    return found;
}

function findQuantifierErrors(normalizedWords, index) {
    const found = new Set();

    for (let i = 1; i < normalizedWords.length; i++) {
        const previous = normalizedWords[i - 1];
        const word = normalizedWords[i];

        if (!QUANTIFIERS.has(previous)) {
            continue;
        }

        if (!isValidWord(word, index)) {
            continue;
        }

        if (word.endsWith("s") || word.length < MIN_QUANTIFIER_NOUN_LENGTH) {
            continue;
        }

        const plural = word + "s";

        if (isValidWord(plural, index)) {
            found.add(word);
        }
    }

    return found;
}

function findMisspellings(text, index) {
    const DOCUMENT_ALLOWLIST = new Set([
        "agreement", "agreements", "party", "parties", "contract", "contracts",
        "clause", "clauses", "liability", "damages", "arbitration", "jurisdiction",
        "waiver", "breach", "confidentiality", "termination", "provision", "provisions",
        "hereunder", "thereof", "whereas", "governing", "compliance", "indemnification",
        "indemnify", "enforceability", "covenant", "stipulation", "subcontractor",
        "statutory", "notwithstanding", "hereby", "therein", "thereunder", "hereto",
        "whereof", "pursuant", "affiliate", "affiliates", "assignor", "assignee",
        "licensor", "licensee", "warranty", "warranties", "obligation", "obligations",
        "noncompete", "noncompetition", "consultant", "consultants", "consulting",
        "contractor", "contractors", "operational", "operations", "reputational",
        "injunctive", "exclusivity", "arbitrator", "arbitrators", "confidential",
        "compensation", "termination", "proceedings", "proceeding", "remedies",
        "remedy", "punitive", "injunctive", "audit", "audits", "consulting"
    ]);

    const found = new Set();
    const rawWords = text.match(/[\p{L}']+/gu) || [];
    const normalizedWords = rawWords.map((w) =>
        w.toLowerCase().replace(/'/g, "")
    );

    findInfinitiveErrors(text).forEach((item) => found.add(item));

    rawWords.forEach((word, wordIndex) => {
        const normalized = normalizedWords[wordIndex];

        if (!normalized) {
            return;
        }

        if (normalized.length <= 2) {
            return;
        }

        if (DOCUMENT_ALLOWLIST.has(normalized)) {
            return;
        }

        if (shouldSkipToken(word)) {
            return;
        }

        if (
            /^[A-Z][a-z]+$/.test(word) ||
            /^[A-Z]{2,}$/.test(word)
        ) {
            return;
        }

        if (/[^\\p{L}'-]/u.test(word)) {
            return;
        }

        if (isValidWord(normalized, index)) {
            return;
        }

        if (isPdfFragment(normalized, normalizedWords)) {
            return;
        }

        if (isLikelyTypo(normalized, index)) {
            found.add(normalized);
        }
    });

    return Array.from(found);
}

document.addEventListener("DOMContentLoaded", () => {
    loadDictionary().catch((error) => {
        console.error("Dictionary preload failed:", error);
    });
});

function shouldIgnoreWord(word) {
    if (!word)
        return true;

    if (word.length <= 2)
        return true;

    if (/^[0-9]+$/.test(word))
        return true;

    if (/^[A-Z]+$/.test(word))
        return true;

    if (/[^\\p{L}'-]/u.test(word))
        return true;

    return false;
}
