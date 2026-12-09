package com.healthcare.app.speech;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.util.Map;

/** ElevenLabs text-to-speech. The API key stays on the server; the browser only ever receives audio. */
@Component
public class ElevenLabsSpeechClient implements SpeechClient {

    private final String apiKey;
    private final String voiceId;
    private final String model;
    private final RestClient client;

    public ElevenLabsSpeechClient(@Value("${app.speech.api-key:}") String apiKey,
                                  @Value("${app.speech.voice-id:}") String voiceId,
                                  @Value("${app.speech.model:eleven_flash_v2_5}") String model,
                                  @Value("${app.speech.base-url:https://api.elevenlabs.io}") String baseUrl,
                                  @Value("${app.speech.timeout-ms:15000}") int timeoutMs) {
        this.apiKey = apiKey;
        this.voiceId = voiceId;
        this.model = model;
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(3000);
        factory.setReadTimeout(timeoutMs);
        this.client = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }

    @Override
    public boolean enabled() {
        return !apiKey.isBlank() && !voiceId.isBlank();
    }

    @Override
    public byte[] synthesize(String text) {
        try {
            byte[] audio = client.post()
                    .uri("/v1/text-to-speech/{voice}?output_format=mp3_44100_64", voiceId)
                    .header("xi-api-key", apiKey)
                    .accept(MediaType.valueOf("audio/mpeg"))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("text", text, "model_id", model))
                    .retrieve()
                    .body(byte[].class);
            if (audio == null || audio.length == 0) {
                throw new SpeechException("empty audio", null);
            }
            return audio;
        } catch (RestClientException e) {
            throw new SpeechException("voice provider failed", e);
        }
    }
}
