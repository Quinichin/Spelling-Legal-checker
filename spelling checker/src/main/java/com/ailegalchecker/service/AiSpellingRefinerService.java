package com.ailegalchecker.service;

import com.ailegalchecker.model.LegalViolation;

import org.json.JSONArray;
import org.json.JSONObject;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.io.InputStream;
import java.io.OutputStream;

@Service
public class AiSpellingRefinerService {
    private static final Pattern JSON_BLOCK = Pattern.compile("\\{.*}", Pattern.DOTALL);

    @Value("${ai.enabled:true}")
    private boolean aiEnabled;

    @Value("${cloudflare.api.token}")
    private String apiToken;

    @Value("${cloudflare.account.id}")
    private String accountId;

    @Value("${ai.model: @cf/google/gemma-4-26b-a4b-it}")
    private String model;

    public record RefinementResult(List<Map<String, String>> spellingErrors, List<String> allowedTerms,
            boolean aiUsed) {
    }

    public boolean isAiAvailable() {
        return aiEnabled
                && apiToken != null
                && !apiToken.isBlank()
                && accountId != null
                && !accountId.isBlank()
                && model != null
                && !model.isBlank();
    }

    public String getAvailabilityIssue() {
        if (!aiEnabled) {
            return "AI is disabled (ai.enabled=false).";
        }

        if (apiToken == null || apiToken.isBlank()) {
            return "Missing Cloudflare API token.";
        }

        if (accountId == null || accountId.isBlank()) {
            return "Missing Cloudflare account ID.";
        }

        if (model == null || model.isBlank()) {
            return "Missing AI model configuration.";
        }

        return "";
    }

    public RefinementResult refine(String documentText, List<String> candidates) {
        if (!isAiAvailable()) {
            List<Map<String, String>> candidateMaps = new ArrayList<>();
            for (String candidate : candidates) {
                Map<String, String> map = new HashMap<>();
                map.put("word", candidate);
                map.put("correction", "");
                candidateMaps.add(map);
            }
            return new RefinementResult(candidateMaps, List.of(), false);
        }

        try {
            String prompt = buildPrompt(documentText, candidates);
            String responseBody = callGemma(prompt);
            return parseResponse(responseBody, candidates);
        } catch (Exception exception) {
            System.err.println("AI spelling refinement failed (model=" + model + "): " + exception.getMessage());
            List<Map<String, String>> candidateMaps = new ArrayList<>();
            for (String candidate : candidates) {
                Map<String, String> map = new HashMap<>();
                map.put("word", candidate);
                map.put("correction", "");
                candidateMaps.add(map);
            }
            return new RefinementResult(candidateMaps, List.of(), false);
        }
    }

    private String buildPrompt(String documentText, List<String> candidates) {
        String truncated = documentText.length() > 12000
                ? documentText.substring(0, 12000) + "\n...[truncated]"
                : documentText;

        String candidateList = candidates.isEmpty()
                ? "none"
                : String.join(", ", candidates);

        return """
                You are an expert proofreader for legal and technical documents.
                Review the document and candidate flags from automated spell checking.

                Return ONLY valid JSON (no markdown) in this shape:
                {
                  "spellingErrors": [
                    {"word": "misspelled word", "correction": "corrected word"},
                    {"word": "another error", "correction": "correction"}
                  ],
                  "allowedTerms": ["valid terms that must NOT be flagged: names, chemicals, formulas, brands, jargon"]
                }

                Rules:
                - Remove false positives from candidates (proper names, chemical formulas like H2O or NaCl, \
                element symbols, units, URLs, file types, technical acronyms, company/product names).
                - Do NOT flag normal phrases just because two adjacent words could spell a different dictionary word \
                (e.g. "so on", "a way", "see the", "as well") or because a singular noun follows a quantifier in valid prose.
                - When Candidates is not "none", spellingErrors must be a SUBSET of Candidates only — remove false \
                positives, do not add new spelling flags.
                - Do not flag correct legal/business English, common contract phrases, or words that are merely absent \
                from a dictionary.
                - Keep only clear spelling mistakes (obvious typos), not grammar preferences.
                - spellingErrors must use the exact text from the document (same spelling/casing as shown).
                - For each error, provide a correction suggestion (the corrected spelling).
                - allowedTerms lists specialized valid words you removed from errors.
                - If candidates is "none", find clear spelling/grammar errors only.

                Candidates: %s

                Document:
                %s
                """

                .formatted(candidateList, truncated);
    }

    private String callGemma(String prompt) throws Exception {
        String url = "https://api.cloudflare.com/client/v4/accounts/"
                + accountId
                + "/ai/run/"
                + model;

        HttpURLConnection connection = (HttpURLConnection) URI.create(url).toURL().openConnection();

        connection.setRequestMethod("POST");
        connection.setDoOutput(true);
        connection.setRequestProperty("Authorization", "Bearer " + apiToken);
        connection.setRequestProperty("Content-Type", "application/json");

        JSONObject requestBody = new JSONObject();
        JSONArray messages = new JSONArray();

        messages.put(new JSONObject().put("role", "user").put("content", prompt));
        requestBody.put("messages", messages);

        byte[] payload = requestBody.toString().getBytes(StandardCharsets.UTF_8);

        try (OutputStream outputStream = connection.getOutputStream()) {
            outputStream.write(payload);
        }

        int status = connection.getResponseCode();
        InputStream stream = (status >= 200 && status < 300)
                ? connection.getInputStream()
                : connection.getErrorStream();

        String responseText = new String(stream.readAllBytes(), StandardCharsets.UTF_8);

        if (status < 200 || status >= 300) {
            throw new RuntimeException(
                    "Cloudflare AI Error "
                            + status
                            + ": "
                            + responseText);
        }

        JSONObject json = new JSONObject(responseText);
        return extractModelText(json);
    }

    private String extractModelText(JSONObject apiResponse) {
        Object result = apiResponse.opt("result");

        if (result instanceof String resultText) {
            return resultText;
        }

        if (result instanceof JSONObject resultObject) {
            JSONArray choices = resultObject.optJSONArray("choices");
            if (choices != null && choices.length() > 0) {
                JSONObject firstChoice = choices.optJSONObject(0);
                if (firstChoice != null) {
                    JSONObject message = firstChoice.optJSONObject("message");
                    if (message != null) {
                        String content = message.optString("content", "").trim();
                        if (!content.isEmpty()) {
                            return content;
                        }
                    }

                    String text = firstChoice.optString("text", "").trim();

                    if (!text.isEmpty()) {
                        return text;
                    }
                }
            }

            String text = resultObject.optString("response", "").trim();

            if (!text.isEmpty()) {
                return text;
            }

            text = resultObject.optString("text", "").trim();

            if (!text.isEmpty()) {
                return text;
            }

            text = resultObject.optString("output_text", "").trim();

            if (!text.isEmpty()) {
                return text;
            }

            JSONArray output = resultObject.optJSONArray("output");

            if (output != null) {
                StringBuilder merged = new StringBuilder();
                for (int i = 0; i < output.length(); i++) {
                    JSONObject item = output.optJSONObject(i);
                    if (item == null) {
                        continue;
                    }

                    String piece = item.optString("text", "").trim();

                    if (!piece.isEmpty()) {
                        if (merged.length() > 0) {
                            merged.append("\n");
                        }
                        merged.append(piece);
                    }
                }

                if (merged.length() > 0) {
                    return merged.toString();
                }
            }
        }
        throw new RuntimeException("Unable to extract AI text from Cloudflare response: " + apiResponse);
    }

    private RefinementResult parseResponse(String modelText, List<String> fallback) {
        String jsonText = extractJson(modelText);
        JSONObject parsed = new JSONObject(jsonText);
        List<Map<String, String>> spelling = new ArrayList<>();
        JSONArray spellingArray = parsed.optJSONArray("spellingErrors");

        if (spellingArray != null) {
            for (int i = 0; i < spellingArray.length(); i++) {
                Object item = spellingArray.get(i);

                if (item instanceof JSONObject errorObj) {
                    String word = errorObj.optString("word", "").trim();
                    String correction = errorObj.optString("correction", "").trim();

                    if (!word.isEmpty()) {
                        Map<String, String> error = new HashMap<>();
                        error.put("word", word);
                        error.put("correction", correction);
                        spelling.add(error);
                    }
                } else if (item instanceof String str) {
                    String word = str.trim();
                    if (!word.isEmpty()) {
                        Map<String, String> error = new HashMap<>();
                        error.put("word", word);
                        error.put("correction", "");
                        spelling.add(error);
                    }
                }
            }
        }

        List<String> allowed = new ArrayList<>();
        JSONArray allowedArray = parsed.optJSONArray("allowedTerms");
        if (allowedArray != null) {
            for (int i = 0; i < allowedArray.length(); i++) {
                String item = allowedArray.getString(i).trim();
                if (!item.isEmpty()) {
                    allowed.add(item);
                }
            }
        }
        return new RefinementResult(spelling, allowed, true);
    }

    private String extractJson(String text) {
        Matcher matcher = JSON_BLOCK.matcher(text.trim());
        if (matcher.find()) {
            return matcher.group();
        }
        return text.trim();
    }

    public List<LegalViolation> findLegalViolations(String text) {
        if (!isAiAvailable() || text == null || text.isBlank()) {
            return List.of();
        }

        try {
            String truncated = text.length() > 12000
                    ? text.substring(0, 12000) + "\n...[truncated]"
                    : text;

            String prompt = """
                    Analyze this contract and identify every clause that may be illegal, abusive, \
                    unfair, or violate worker or consumer rights (English or Vietnamese law).

                    Return ONLY valid JSON (no markdown):
                    {
                      "violations": [
                        {
                          "clause": "exact sentence from the contract",
                          "violationType": "e.g. privacy violation, wage theft, unconscionable term",
                          "law": "name of law or legal principle (e.g. Fair Labor Standards Act, Bộ luật Lao động 2019)",
                          "article": "article/section if applicable (e.g. Article 17, Điều 21)",
                          "reason": "one sentence explaining why this clause is problematic"
                        }
                      ]
                    }

                    Rules:
                    - Include all issues: overtime, document withholding, resignation bans, penalties, \
                    waivers, unsafe work, privacy violations, retaliation, hidden fees, etc.
                    - Use clause wording as close as possible to the contract text.
                    - For Vietnamese documents, cite Vietnamese law when possible.
                    - For US/English documents, cite relevant US federal/state or common consumer protection principles.

                    Contract:
                    """
                    + truncated;

            String response = callGemma(prompt);
            String jsonText = extractJson(response);
            JSONObject json = new JSONObject(jsonText);
            JSONArray violations = json.optJSONArray("violations");
            List<LegalViolation> results = new ArrayList<>();

            if (violations != null) {
                for (int i = 0; i < violations.length(); i++) {
                    JSONObject item = violations.optJSONObject(i);
                    if (item == null) {
                        continue;
                    }

                    String clause = item.optString("clause", "").trim();
                    if (clause.isEmpty()) {
                        continue;
                    }

                    LegalViolation violation = new LegalViolation();
                    violation.setClause(clause);
                    violation.setViolationType(item.optString("violationType", "").trim());
                    violation.setLaw(item.optString("law", "").trim());
                    violation.setArticle(item.optString("article", "").trim());
                    violation.setReason(item.optString("reason", "").trim());
                    results.add(violation);
                }
            }

            if (!results.isEmpty()) {
                return results;
            }

            JSONArray legacyClauses = json.optJSONArray("clauses");
            if (legacyClauses == null) {
                return List.of();
            }

            for (int i = 0; i < legacyClauses.length(); i++) {
                String clause = legacyClauses.getString(i).trim();
                if (!clause.isEmpty()) {
                    LegalViolation violation = new LegalViolation();
                    violation.setClause(clause);
                    results.add(violation);
                }
            }
            return results;
        } catch (Exception e) {
            System.err.println("AI legal-violation detection failed: " + e.getMessage());
            return List.of();
        }
    }

    public List<String> findIllegalClauses(String text) {
        List<String> clauses = new ArrayList<>();
        for (LegalViolation violation : findLegalViolations(text)) {
            clauses.add(violation.getClause());
        }
        return clauses;
    }
}
