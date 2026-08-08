package com.ailegalchecker.model;

import java.util.List;

public class LegalResult {
    private List<String> legalRisks;
    private List<Violation> violations;

    public List<String> getLegalRisks() {
        return legalRisks;
    }

    public void setLegalRisks(List<String> legalRisks) {
        this.legalRisks = legalRisks;
    }

    public List<Violation> getViolations() {
        return violations;
    }

    public void setViolations(List<Violation> violations) {
        this.violations = violations;
    }
}