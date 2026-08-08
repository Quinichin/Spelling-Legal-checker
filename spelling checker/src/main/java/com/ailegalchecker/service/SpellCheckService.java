package com.ailegalchecker.service;

import jakarta.annotation.PostConstruct;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import com.ailegalchecker.model.SpellingError;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class SpellCheckService {

    private static final Set<String> IGNORE_WORDS = Set.of(
            "i", "a", "an", "am", "as", "at", "be", "by", "do", "go", "he", "if", "in",
            "is", "it", "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we",
            "và", "với", "hay", "hoặc", "nhưng", "mà", "là", "thì", "của", "cho", "để", "bởi");

    private static final Set<String> SPLIT_STOP_WORDS = Set.of(
            "a", "an", "am", "as", "at", "be", "by", "do", "go", "he", "if", "in", "is", "it",
            "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we", "the", "for",
            "not", "but", "are", "was", "were", "has", "had", "have", "this", "that", "these",
            "those", "with", "from", "they", "you", "her", "his", "our", "she", "him", "who",
            "how", "why", "when", "where", "what", "which", "there", "here", "then", "than",
            "them", "into", "also", "just", "only", "very", "such", "some", "can", "will",
            "now", "about", "after", "before", "else", "well", "far", "see", "and", "any");

    private static final Set<String> SPLIT_PREFIXES = Set.of(
            "re", "un", "pre", "non", "anti", "co", "de", "mis", "over", "under", "out", "up");

    private static final Set<String> SPLIT_FALSE_POSITIVE_MERGES = Set.of(
            "herewith", "seethe", "aswell", "mein", "fora", "orless", "hadit", "iwas",
            "termas", "becalled", "inwheel", "andre", "andis", "itas", "andas", "asocial",
            "init", "toit", "aneed", "tobe", "aplace", "outbooks", "latera");

    private static final int MIN_SPLIT_MERGED_LENGTH = 7;

    private static final int MIN_QUANTIFIER_NOUN_LENGTH = 7;

    private static final Set<String> QUANTIFIERS = Set.of(
            "many", "more", "several", "few", "some", "two", "three", "four", "five",
            "six", "seven", "eight", "nine", "ten", "both", "all", "these", "those",
            "other", "each", "every", "numerous", "multiple");

    private static final int MIN_WORD_LENGTH = 4;

    private static final Set<String> DOCUMENT_ALLOWLIST = Set.of(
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
            "injunctive", "exclusivity", "confidential", "compensation", "proceedings",
            "proceeding", "remedies", "remedy", "punitive", "audit", "audits");

    private static final List<String> LEGAL_RISK_PHRASES = List.of(
            "waive", "waiver", "give up rights", "class actions", "collective claims", "surveillance",
            "representative proceedings", "punitive damages", "statutory penalties", "file complaints",
            "injunctive relief", "binding arbitration", "private arbitration", "arbitration selected",
            "resolved exclusively through", "waive right to sue", "non-compete", "device usage data",
            "non-competition", "competing business", "same industry sector", "workplace safety laws",
            "not accept employment", "cannot work for competitors", "eight years", "without consent",
            "delay payment", "withhold compensation", "withhold final", "withhold wages", "without cause",
            "retain possession", "identification documents", "access credentials", "labor laws",
            "personal contact devices", "surrender", "passport", "refuse to return", "social media",
            "available at all times", "at all times during", "public disclosure", "banking records",
            "reputational damages", "financial liability", "before contacting outside", "personal phone",
            "internal review before", "tracking software", "location records", "anti-discrimination laws",
            "reviewed, recorded, archived", "may be reviewed, recorded", "liable for all damages",
            "unlimited liability", "not be responsible for incidental", "minimum wage laws",
            "health-related issues", "damages determined solely", "financial damages determined",
            "without overtime", "overtime pay", "legally required breaks", "16 hours per day",
            "7 days per week", "may not resign", "seek employment elsewhere", "immediate termination",
            "government agencies", "hazardous conditions", "without safety equipment", "personal losses",
            "reports illegal conduct", "private information", "terminate without notice",
            "phạt tiền", "phạt vi phạm", "mức phạt", "bồi thường toàn bộ", "không được nghỉ việc",
            "không được chấm dứt", "cấm nghỉ việc", "không được khiếu nại", "không được tố cáo",
            "không được khởi kiện", "từ bỏ quyền", "miễn trừ trách nhiệm", "trọng tài bắt buộc",
            "giữ hộ chiếu", "chậm trả lương", "theo dõi vị trí", "không có sự đồng ý",
            "giữ giấy tờ tùy thân", "giữ căn cước", "giữ bằng gốc", "khấu trừ lương", "giữ lương",
            "không trả làm thêm giờ", "làm việc 16 giờ", "7 ngày mỗi tuần", "không có ngày nghỉ",
            "giám sát điện thoại", "truy cập tài khoản cá nhân", "thu thập dữ liệu cá nhân",
            "sa thải ngay lập tức", "chấm dứt không báo trước", "không cần lý do", "điều khoản bất lợi");

    private static final Pattern CHEMICAL_FORMULA = Pattern.compile("^(\\(?[A-Z][a-z]?\\d*\\)?)+\\d*$");

    private final Set<String> dictionary = new HashSet<>();

    private final Map<Integer, List<String>> wordsByLength = new HashMap<>();

    @PostConstruct
    public void loadDictionary() throws Exception {
        loadWordFile("static/dictionary-en.txt");
        loadWordFile("static/dictionary-extra.txt");
        buildLengthIndex();
    }

    private void loadWordFile(String path) throws Exception {
        if (path == null) {
            throw new IllegalArgumentException("Path cannot be null");
        }

        ClassPathResource resource = new ClassPathResource(path);
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                String word = line.trim().toLowerCase(Locale.ROOT);
                if (!word.isEmpty()) {
                    dictionary.add(word);
                }
            }
        }
    }

    private void buildLengthIndex() {
        for (String word : dictionary) {
            wordsByLength.computeIfAbsent(word.length(), key -> new ArrayList<>()).add(word);
        }
    }

    public List<String> findMisspellings(String text) {
        Set<String> found = new LinkedHashSet<>();
        if (text == null || text.isBlank()) {
            return List.of();
        }

        Matcher matcher = Pattern.compile("\\b[a-zA-Z']+\\b").matcher(text);
        List<String> rawWords = new ArrayList<>();
        List<String> normalizedWords = new ArrayList<>();

        while (matcher.find()) {
            rawWords.add(matcher.group());
            normalizedWords.add(matcher.group().toLowerCase(Locale.ROOT).replace("'", ""));
        }

        found.addAll(findInfinitiveErrors(text));

        for (int i = 0; i < rawWords.size(); i++) {
            String word = rawWords.get(i);
            String normalized = normalizedWords.get(i);
            if (normalized.length() <= 2 || DOCUMENT_ALLOWLIST.contains(normalized)) {
                continue;
            }

            if (shouldSkipToken(normalized)) {
                continue;
            }

            if (isProperNoun(word)) {
                continue;
            }

            if (isValidWord(normalized)) {
                continue;
            }

            if (isPdfFragment(normalized, normalizedWords)) {
                continue;
            }

            if (isLikelyTypo(normalized)) {
                found.add(normalized);
            }
        }
        return new ArrayList<>(found);
    }

    public List<String> findLegalTerms(String text) {
        Set<String> clauses = new LinkedHashSet<>();
        if (text == null || text.isBlank()) {
            return List.of();
        }

        for (String sentence : splitIntoClauses(text)) {
            if (isLegalRiskClause(sentence)) {
                clauses.add(sentence);
            }
        }
        return new ArrayList<>(clauses);
    }

    private String normalizeSentenceBoundaries(String text) {
        return text.replaceAll("([.!?])(?=[A-Za-z])", "$1 ");
    }

    private List<String> splitIntoClauses(String text) {
        List<String> clauses = new ArrayList<>();
        String normalizedText = normalizeSentenceBoundaries(text);
        for (String block : normalizedText.split("\\R+")) {
            String trimmed = block.trim();
            if (trimmed.isEmpty()) {
                continue;
            }

            for (String sentence : trimmed.split("(?<=[.!?])\\s+")) {
                String clause = sentence.trim();
                if (!clause.isEmpty()) {
                    clauses.add(clause);
                }
            }
        }
        return clauses;
    }

    private boolean isLegalRiskClause(String sentence) {
        String lower = sentence.toLowerCase(Locale.ROOT);
        for (String phrase : LEGAL_RISK_PHRASES) {
            if (lower.contains(phrase)) {
                return true;
            }
        }

        if (lower.contains("penalty") || lower.contains("fine of $") || lower.contains("penalty of $")) {
            return true;
        }

        return lower.contains("unlawful") && lower.contains("agreement");
    }

    private boolean containsAny(String text, String... needles) {
        for (String needle : needles) {
            if (text.contains(needle)) {
                return true;
            }
        }
        return false;
    }

    private Set<String> findSplitWordErrors(List<String> words) {
        Set<String> found = new LinkedHashSet<>();
        for (int i = 0; i < words.size() - 1; i++) {
            String first = words.get(i);
            String second = words.get(i + 1);
            String merged = first + second;
            if (!isLikelyPdfSplit(first, second, merged)) {
                continue;
            }

            if (isValidWord(first) && isValidWord(second)) {
                found.add(first + " " + second);
            }
        }
        return found;
    }

    private boolean isLikelyPdfSplit(String first, String second, String merged) {
        if (merged.length() < MIN_SPLIT_MERGED_LENGTH || !isValidWord(merged)) {
            return false;
        }

        if (SPLIT_FALSE_POSITIVE_MERGES.contains(merged)) {
            return false;
        }

        if (SPLIT_STOP_WORDS.contains(second)) {
            return false;
        }

        if (SPLIT_STOP_WORDS.contains(first) && !SPLIT_PREFIXES.contains(first)) {
            return false;
        }

        if (SPLIT_PREFIXES.contains(first)) {
            return second.length() >= 3;
        }

        return first.length() >= 3 && second.length() >= 3;
    }

    private Set<String> findInfinitiveErrors(String text) {
        Set<String> found = new LinkedHashSet<>();
        Matcher matcher = Pattern.compile(
                "\\bi\\s+(what|which|whom|when|where|why)\\s+to\\b",
                Pattern.CASE_INSENSITIVE).matcher(text);

        while (matcher.find()) {
            found.add(matcher.group(1).toLowerCase(Locale.ROOT));
        }

        return found;
    }

    private Set<String> findQuantifierErrors(List<String> words) {
        Set<String> found = new LinkedHashSet<>();
        for (int i = 1; i < words.size(); i++) {
            String previous = words.get(i - 1);
            String word = words.get(i);
            if (!QUANTIFIERS.contains(previous)
                    || !isValidWord(word)
                    || word.endsWith("s")
                    || word.length() < MIN_QUANTIFIER_NOUN_LENGTH) {
                continue;
            }

            if (isValidWord(word + "s")) {
                found.add(word);
            }
        }

        return found;
    }

    private boolean shouldSkipToken(String word) {
        if (word.length() <= 1 || IGNORE_WORDS.contains(word)) {
            return true;
        }

        if (word.chars().anyMatch(Character::isDigit)
                || word.contains(".")
                || word.contains("/")
                || word.contains("@")) {
            return true;
        }

        return looksLikeChemicalFormula(word);
    }

    private boolean looksLikeChemicalFormula(String word) {
        if (!word.chars().anyMatch(Character::isUpperCase)) {
            return false;
        }

        return CHEMICAL_FORMULA.matcher(word).matches();
    }

    private boolean isValidWord(String word) {
        if (dictionary.contains(word)) {
            return true;
        }

        if (word.endsWith("'s") && dictionary.contains(word.substring(0, word.length() - 2))) {
            return true;
        }

        if (word.endsWith("s") && word.length() > 3 && dictionary.contains(word.substring(0, word.length() - 1))) {
            return true;
        }

        if (word.endsWith("es") && word.length() > 4 && dictionary.contains(word.substring(0, word.length() - 2))) {
            return true;
        }

        if (word.endsWith("ies") && word.length() > 4) {
            String base = word.substring(0, word.length() - 3) + "y";
            return dictionary.contains(base);
        }

        if (word.endsWith("ed") && word.length() > 4 && dictionary.contains(word.substring(0, word.length() - 2))) {
            return true;
        }

        return word.endsWith("ing")
                && word.length() > 5
                && dictionary.contains(word.substring(0, word.length() - 3));
    }

    private boolean isPdfFragment(String word, List<String> allWords) {
        for (String other : allWords) {
            if (!other.equals(word)
                    && other.length() > word.length() + 1
                    && other.startsWith(word)) {
                return true;
            }
        }

        return false;
    }

    private boolean isProperNoun(String word) {
        return word.length() > 1
                && Character.isUpperCase(word.charAt(0))
                && word.substring(1).chars().allMatch(Character::isLowerCase);
    }

    private boolean isLikelyTypo(String word) {
        if (word.length() < MIN_WORD_LENGTH) {
            return false;
        }

        String bestSuggestion = null;
        int bestScore = -1;
        for (int length = word.length() - 1; length <= word.length() + 1; length++) {
            List<String> bucket = wordsByLength.get(length);
            if (bucket == null) {
                continue;
            }

            for (String entry : bucket) {
                if (entry.charAt(0) != word.charAt(0)) {
                    continue;
                }

                int distance = levenshtein(word, entry);
                if (distance != 1 || entry.length() != word.length()) {
                    continue;
                }

                int prefix = commonPrefixLength(word, entry);
                int score = prefix * 10 + entry.length();
                if (score > bestScore) {
                    bestScore = score;
                    bestSuggestion = entry;
                }
            }
        }

        if (bestSuggestion == null) {
            return false;
        }

        return commonPrefixLength(word, bestSuggestion) >= 1
                && bestSuggestion.length() >= word.length();
    }

    private int commonPrefixLength(String a, String b) {
        int length = 0;
        while (length < a.length() && length < b.length() && a.charAt(length) == b.charAt(length)) {
            length++;
        }

        return length;
    }

    private int levenshtein(String a, String b) {
        int[][] matrix = new int[a.length() + 1][b.length() + 1];
        for (int i = 0; i <= a.length(); i++) {
            matrix[i][0] = i;
        }

        for (int j = 0; j <= b.length(); j++) {
            matrix[0][j] = j;
        }

        for (int i = 1; i <= a.length(); i++) {
            for (int j = 1; j <= b.length(); j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                matrix[i][j] = Math.min(
                        Math.min(matrix[i - 1][j] + 1, matrix[i][j - 1] + 1),
                        matrix[i - 1][j - 1] + cost);
            }
        }

        return matrix[a.length()][b.length()];
    }

    public String getSuggestion(String misspelledWord) {
        if (misspelledWord == null || misspelledWord.isBlank()) {
            return "";
        }

        String normalized = misspelledWord.toLowerCase(Locale.ROOT);
        if (containsVietnameseCharacters(normalized)) {
            return generateVietnameseSuggestion(normalized);
        }

        String bestSuggestion = null;
        int bestScore = -1;
        for (int length = Math.max(1, normalized.length() - 1); length <= normalized.length() + 1; length++) {
            List<String> bucket = wordsByLength.get(length);
            if (bucket == null) {
                continue;
            }

            for (String entry : bucket) {
                if (entry.length() == 0 || normalized.length() == 0) {
                    continue;
                }

                if (entry.charAt(0) != normalized.charAt(0)) {
                    continue;
                }

                int distance = levenshtein(normalized, entry);
                if (distance > 2) {
                    continue;
                }

                int prefix = commonPrefixLength(normalized, entry);
                int score = prefix * 10 + entry.length();
                if (score > bestScore) {
                    bestScore = score;
                    bestSuggestion = entry;
                }
            }
        }
        return bestSuggestion != null ? bestSuggestion : "";
    }

    private boolean containsVietnameseCharacters(String text) {
        for (char c : text.toCharArray()) {
            if (c >= '\u0100' && c <= '\u01FF') {
                return true;
            }

            if (c >= '\u0300' && c <= '\u036F') {
                return true;
            }
        }
        return false;
    }

    private String generateVietnameseSuggestion(String word) {
        String[] parts = word.split("\\s+");
        if (parts.length > 1) {
            return parts[0];
        }

        String withoutDiacritics = removeDiacritics(word);
        if (!withoutDiacritics.equals(word)) {
            return withoutDiacritics;
        }

        return "";
    }

    private String removeDiacritics(String text) {
        String normalized = java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFD);
        StringBuilder sb = new StringBuilder();
        for (char c : normalized.toCharArray()) {
            if (Character.getType(c) != Character.NON_SPACING_MARK) {
                sb.append(c);
            }
        }
        return sb.toString();
    }

    public int findWordPosition(String text, String word) {
        if (text == null || word == null || word.isBlank()) {
            return -1;
        }

        Pattern pattern = Pattern.compile("\\b" + Pattern.quote(word) + "\\b", Pattern.CASE_INSENSITIVE);
        Matcher matcher = pattern.matcher(text);
        if (matcher.find()) {
            return matcher.start();
        }

        return -1;
    }
}
