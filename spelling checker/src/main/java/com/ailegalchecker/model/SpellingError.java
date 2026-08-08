package com.ailegalchecker.model;

public class SpellingError {

    private String context;
    private String original;
    private String correction;
    private int startIndex;
    private int endIndex;

    public SpellingError() {
    }

    public SpellingError(String original, String correction, int startIndex, int endIndex) {
        this.original = original;
        this.correction = correction;
        this.startIndex = startIndex;
        this.endIndex = endIndex;
    }

    public String getOriginal() {
        return original;
    }

    public void setOriginal(String original) {
        this.original = original;
    }

    public String getCorrection() {
        return correction;
    }

    public void setCorrection(String correction) {
        this.correction = correction;
    }

    public String getSuggestion() {
        return correction;
    }

    public void setSuggestion(String suggestion) {
        this.correction = suggestion;
    }

    public String getContext() {
        return context;
    }

    public void setContext(String context) {
        this.context = context;
    }

    public int getStartIndex() {
        return startIndex;
    }

    public void setStartIndex(int startIndex) {
        this.startIndex = startIndex;
    }

    public int getEndIndex() {
        return endIndex;
    }

    public void setEndIndex(int endIndex) {
        this.endIndex = endIndex;
    }

    public String getDisplayFix() {
        if (this.original == null || this.correction == null) {
            return "";
        }
        return this.original + " -> " + this.correction;
    }
}