package com.ailegalchecker.model;

import java.util.ArrayList;
import java.util.List;

public class AnalysisResponse {
    private String summary = "";
    private boolean aiRefined = false;
    private List<String> allowedTerms = new ArrayList<>();
    private List<String> legalRisks = new ArrayList<>();
    private List<LegalViolation> legalViolations = new ArrayList<>();
    private List<SpellingError> spellingErrors = new ArrayList<>();

    public List<SpellingError> getSpellingErrors() {
        return spellingErrors;
    }

    public void setSpellingErrors(List<SpellingError> spellingErrors) {
        this.spellingErrors = spellingErrors;
    }

    public List<String> getLegalRisks() {
        return legalRisks;
    }

    public void setLegalRisks(List<String> legalRisks) {
        this.legalRisks = legalRisks;
    }

    public List<LegalViolation> getLegalViolations() {
        return legalViolations;
    }

    public void setLegalViolations(List<LegalViolation> legalViolations) {
        this.legalViolations = legalViolations;
    }

    public List<String> getAllowedTerms() {
        return allowedTerms;
    }

    public void setAllowedTerms(List<String> allowedTerms) {
        this.allowedTerms = allowedTerms;
    }

    public String getSummary() {
        return summary;
    }

    public void setSummary(String summary) {
        this.summary = summary;
    }

    public boolean isAiRefined() {
        return aiRefined;
    }

    public void setAiRefined(boolean aiRefined) {
        this.aiRefined = aiRefined;
    }
}