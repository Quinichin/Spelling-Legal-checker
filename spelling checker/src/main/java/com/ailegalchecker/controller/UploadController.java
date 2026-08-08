package com.ailegalchecker.controller;

import com.ailegalchecker.model.AnalysisResponse;
import com.ailegalchecker.model.AnalyzeRequest;
import com.ailegalchecker.model.DocumentAnalysisResponse;

import com.ailegalchecker.service.AIService;
import com.ailegalchecker.service.OCRService;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api")
public class UploadController {

    @Autowired
    private OCRService ocrService;

    @Autowired
    private AIService aiService;

    @PostMapping("/upload")
    public ResponseEntity<AnalysisResponse> uploadPDF(@RequestParam("file") MultipartFile file) {
        try {
            String extractedText = ocrService.extractText(file);
            return ResponseEntity.ok(aiService.analyzeLegalDocument(extractedText));
        } catch (Exception e) {
            AnalysisResponse error = new AnalysisResponse();
            error.setSummary("OCR failed: " + e.getMessage());
            return ResponseEntity.internalServerError().body(error);
        }
    }

    @PostMapping("/upload-document")
    public ResponseEntity<DocumentAnalysisResponse> uploadDocument(@RequestParam("file") MultipartFile file) {
        DocumentAnalysisResponse response = new DocumentAnalysisResponse();
        try {
            String extractedText = ocrService.extractText(file);
            response.setExtractedText(extractedText);
            return ResponseEntity.ok(response);
        } catch (Exception e) {
            AnalysisResponse error = new AnalysisResponse();
            error.setSummary("Document processing failed: " + e.getMessage());
            response.setAnalysis(error);
            return ResponseEntity.internalServerError().body(response);
        }
    }

    @PostMapping("/analyze-text")
    public ResponseEntity<AnalysisResponse> analyzeText(@RequestBody AnalyzeRequest request) {
        if (request == null || request.getText() == null || request.getText().isBlank()) {
            AnalysisResponse error = new AnalysisResponse();
            error.setSummary("No text provided for analysis.");
            return ResponseEntity.badRequest().body(error);
        }
        return ResponseEntity.ok(aiService.analyzeLegalDocument(request.getText(), request.getSpellingCandidates()));
    }

    @PostMapping("/analyze-spelling-ai")
    public ResponseEntity<AnalysisResponse> analyzeSpellingAi(@RequestBody AnalyzeRequest request) {
        if (request == null || request.getText() == null || request.getText().isBlank()) {
            AnalysisResponse error = new AnalysisResponse();
            error.setSummary("No text provided for analysis.");
            return ResponseEntity.badRequest().body(error);
        }
        return ResponseEntity.ok(aiService.analyzeSpellingWithAiOnly(request.getText()));
    }

    @PostMapping("/analyze-legal-ai")
    public ResponseEntity<AnalysisResponse> analyzeLegalAi(@RequestBody AnalyzeRequest request) {
        if (request == null || request.getText() == null || request.getText().isBlank()) {
            AnalysisResponse error = new AnalysisResponse();
            error.setSummary("No text provided for analysis.");
            return ResponseEntity.badRequest().body(error);
        }
        return ResponseEntity.ok(aiService.analyzeLegalWithAiOnly(request.getText()));
    }
}
