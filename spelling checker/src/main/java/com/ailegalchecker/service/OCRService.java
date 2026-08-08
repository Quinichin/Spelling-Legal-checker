package com.ailegalchecker.service;

import org.json.JSONObject;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

import org.apache.poi.hwpf.HWPFDocument;
import org.apache.poi.hwpf.extractor.WordExtractor;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.extractor.XWPFWordExtractor;

@Service
public class OCRService {
        @Value("${ocr.api.key}")
        private String apiKey;

        public String extractText(MultipartFile file) throws Exception {
                String filename = file.getOriginalFilename();
                if (filename == null) {
                        throw new Exception("Invalid file");
                }

                filename = filename.toLowerCase();

                if (filename.endsWith(".docx")) {
                        try (
                                        InputStream is = file.getInputStream();
                                        XWPFDocument document = new XWPFDocument(is);
                                        XWPFWordExtractor extractor = new XWPFWordExtractor(document)) {
                                return extractor.getText();
                        }
                } else if (filename.endsWith(".doc")) {
                        try (
                                        InputStream is = file.getInputStream();
                                        HWPFDocument document = new HWPFDocument(is);
                                        WordExtractor extractor = new WordExtractor(document)) {
                                return extractor.getText();
                        }
                } else if (filename.endsWith(".pdf")) {
                        String boundary = "----WebKitFormBoundary";
                        URL url = java.net.URI.create("https://api.ocr.space/parse/image").toURL();
                        HttpURLConnection connection = (HttpURLConnection) url.openConnection();

                        connection.setDoOutput(true);
                        connection.setRequestMethod("POST");
                        connection.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);

                        OutputStream outputStream = connection.getOutputStream();
                        PrintWriter writer = new PrintWriter(
                                        new OutputStreamWriter(outputStream, StandardCharsets.UTF_8), true);

                        writer.append("--").append(boundary).append("\r\n");
                        writer.append("Content-Disposition: form-data; name=\"apikey\"\r\n\r\n");
                        writer.append(apiKey).append("\r\n");
                        writer.append("--").append(boundary).append("\r\n");
                        writer.append("Content-Disposition: form-data; name=\"file\"; filename=\""
                                        + file.getOriginalFilename() + "\"\r\n");
                        writer.append("Content-Type: application/pdf\r\n\r\n");
                        writer.flush();

                        outputStream.write(file.getBytes());
                        outputStream.flush();

                        writer.append("\r\n");
                        writer.append("--").append(boundary).append("--\r\n");
                        writer.close();

                        BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream()));
                        StringBuilder response = new StringBuilder();
                        String line;
                        while ((line = reader.readLine()) != null) {
                                response.append(line);
                        }

                        reader.close();
                        JSONObject json = new JSONObject(response.toString());
                        return json
                                        .getJSONArray("ParsedResults")
                                        .getJSONObject(0)
                                        .getString("ParsedText");
                }
                throw new Exception("Only PDF, DOCX, and DOC files are supported");
        }
}