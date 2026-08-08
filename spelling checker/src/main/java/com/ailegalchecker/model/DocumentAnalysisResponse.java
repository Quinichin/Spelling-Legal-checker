package com.ailegalchecker.model;

import java.util.List;
import java.util.ArrayList;

public class DocumentAnalysisResponse {
    private String extractedText = "";
    private String documentId = "";
    private LegalResult legalResult = new LegalResult();
    private AnalysisResponse analysis = new AnalysisResponse();
    private List<SpellingError> spellingErrors = new ArrayList<>();

    public String getExtractedText() {
        return extractedText;
    }

    public void setExtractedText(String extractedText) {
        this.extractedText = extractedText;
    }

    public AnalysisResponse getAnalysis() {
        return analysis;
    }

    public void setAnalysis(AnalysisResponse analysis) {
        this.analysis = analysis;
    }

    public String getDocumentId() {
        return documentId;
    }

    public void setDocumentId(String documentId) {
        this.documentId = (documentId != null) ? documentId : "";
    }

    public List<SpellingError> getSpellingErrors() {
        return spellingErrors;
    }

    public void setSpellingErrors(List<SpellingError> spellingErrors) {
        this.spellingErrors = (spellingErrors != null) ? spellingErrors : new ArrayList<>();
    }

    public LegalResult getLegalResult() {
        return legalResult;
    }

    public void setLegalResult(LegalResult legalResult) {
        this.legalResult = legalResult;
    }
}