package com.ailegalchecker.service;

import com.ailegalchecker.model.AnalysisResponse;
import com.ailegalchecker.model.LegalViolation;
import com.ailegalchecker.model.SpellingError;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

@Service
public class AIService {

    @Autowired
    private SpellCheckService spellCheckService;

    @Autowired
    private AiSpellingRefinerService aiSpellingRefinerService;

    public AnalysisResponse analyzeLegalDocument(String text) {
        return analyzeLegalDocument(text, null);
    }

    public AnalysisResponse analyzeLegalDocument(String text, java.util.List<String> spellingCandidates) {
        AnalysisResponse response = new AnalysisResponse();
        if (text == null || text.isBlank()) {
            response.setSummary("No text could be extracted from the document.");
            return response;
        }

        var spelling = spellingCandidates != null && !spellingCandidates.isEmpty()
                ? new ArrayList<>(spellingCandidates)
                : new ArrayList<>(spellCheckService.findMisspellings(text));

        var refinement = aiSpellingRefinerService.refine(text, spelling);
        List<LegalViolation> legalViolations = aiSpellingRefinerService.findLegalViolations(text);
        LinkedHashSet<String> legalRisks = new LinkedHashSet<>();
        for (LegalViolation violation : legalViolations) {
            if (violation.getClause() != null
                    && !violation.getClause().isBlank()) {
                legalRisks.add(violation.getClause());
            }
        }

        if (legalRisks.isEmpty()) {
            legalRisks.addAll(spellCheckService.findLegalTerms(text));
            legalRisks.addAll(aiSpellingRefinerService.findIllegalClauses(text));
        }

        response.setSpellingErrors(convertToSpellingErrorsFromAi(refinement.spellingErrors()));
        response.setLegalRisks(new ArrayList<>(legalRisks));
        response.setLegalViolations(new ArrayList<>(legalViolations));
        response.setAllowedTerms(refinement.allowedTerms());
        response.setAiRefined(refinement.aiUsed() || !legalViolations.isEmpty());
        response.setSummary(buildSummary(
                refinement.spellingErrors().size(),
                legalRisks.size(),
                refinement.allowedTerms().size(),
                refinement.aiUsed()));
        return response;
    }

    public AnalysisResponse analyzeSpellingWithAiOnly(String text) {
        AnalysisResponse response = new AnalysisResponse();
        if (text == null || text.isBlank()) {
            response.setSummary("No text provided for AI spelling analysis.");
            return response;
        }

        if (!aiSpellingRefinerService.isAiAvailable()) {
            response.setSummary("AI spelling analysis unavailable: " + aiSpellingRefinerService.getAvailabilityIssue());
            response.setAiRefined(false);
            return response;
        }

        var refinement = aiSpellingRefinerService.refine(text, List.of());
        response.setSpellingErrors(convertToSpellingErrorsFromAi(refinement.spellingErrors()));
        response.setAllowedTerms(refinement.allowedTerms());
        response.setAiRefined(refinement.aiUsed());
        response.setSummary(refinement.aiUsed()
                ? "AI spelling analysis complete."
                : "AI spelling analysis failed. Check backend logs for Cloudflare response details.");
        return response;
    }

    public AnalysisResponse analyzeLegalWithAiOnly(String text) {
        AnalysisResponse response = new AnalysisResponse();
        if (text == null || text.isBlank()) {
            response.setSummary("No text provided for AI legal-term analysis.");
            return response;
        }

        if (!aiSpellingRefinerService.isAiAvailable()) {
            response.setSummary(
                    "AI legal-term analysis unavailable: " + aiSpellingRefinerService.getAvailabilityIssue());
            response.setAiRefined(false);
            return response;
        }

        var legalViolations = aiSpellingRefinerService.findLegalViolations(text);
        List<String> clauses = new ArrayList<>();
        for (LegalViolation violation : legalViolations) {
            clauses.add(violation.getClause());
        }

        response.setLegalViolations(new ArrayList<>(legalViolations));
        response.setLegalRisks(new ArrayList<>(new LinkedHashSet<>(clauses)));
        response.setAiRefined(true);
        response.setSummary("AI legal-term analysis complete.");
        if (legalViolations.isEmpty()) {
            response.setSummary("AI legal-term analysis returned no risky clauses.");
            response.setAiRefined(true);
        }
        return response;
    }

    private String buildSummary(int spellingCount, int legalCount, int allowedCount, boolean aiUsed) {
        if (spellingCount == 0 && legalCount == 0) {
            return aiUsed
                    ? "No spelling or legal issues found (AI-reviewed)."
                    : "No spelling or legal risk terms detected.";
        }

        String base = String.format(
                "Found %d spelling issue(s) and %d legal term(s) to review.",
                spellingCount,
                legalCount);

        if (aiUsed && allowedCount > 0) {
            base += " AI ignored " + allowedCount + " valid name/technical term(s).";
        } else if (aiUsed) {
            base += " Results reviewed by AI.";
        }
        return base;
    }

    private List<SpellingError> convertToSpellingErrorsFromAi(List<java.util.Map<String, String>> aiErrors) {
        List<SpellingError> errors = new ArrayList<>();
        for (java.util.Map<String, String> error : aiErrors) {
            String word = error.get("word");
            String correction = error.getOrDefault("correction", "");
            if (word != null && !word.isBlank()) {
                SpellingError spellingError = new SpellingError(word, correction, 0, word.length());
                errors.add(spellingError);
            }
        }
        return errors;
    }

    private List<SpellingError> convertToSpellingErrors(List<String> spellingErrorStrings, String text) {
        List<SpellingError> errors = new ArrayList<>();
        for (String error : spellingErrorStrings) {
            String suggestion = spellCheckService.getSuggestion(error);
            int startIndex = spellCheckService.findWordPosition(text, error);
            int endIndex = startIndex >= 0 ? startIndex + error.length() : 0;
            SpellingError spellingError = new SpellingError(error, suggestion, startIndex, endIndex);
            errors.add(spellingError);
        }
        return errors;
    }
}