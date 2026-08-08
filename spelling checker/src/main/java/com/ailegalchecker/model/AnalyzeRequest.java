package com.ailegalchecker.model;

import java.util.ArrayList;
import java.util.List;

public class AnalyzeRequest {
    private String text = "";
    private List<String> spellingCandidates = new ArrayList<>();

    public String getText() {
        return text;
    }

    public void setText(String text) {
        this.text = text;
    }

    public List<String> getSpellingCandidates() {
        return spellingCandidates;
    }

    public void setSpellingCandidates(List<String> spellingCandidates) {
        this.spellingCandidates = spellingCandidates;
    }
}
