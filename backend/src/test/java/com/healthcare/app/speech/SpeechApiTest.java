package com.healthcare.app.speech;

import com.healthcare.app.support.ApiTest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.util.Map;

import static org.hamcrest.Matchers.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@DisplayName("Speech API (AI doctor voice)")
@TestPropertySource(properties = "app.speech.rate-limit-per-minute=3")
class SpeechApiTest extends ApiTest {

    @MockitoBean SpeechClient speech;

    private static final byte[] MP3 = {'I', 'D', '3', 1, 2, 3};

    private void voiceOn() {
        when(speech.enabled()).thenReturn(true);
        when(speech.synthesize(anyString())).thenReturn(MP3);
    }

    @Test
    void speak_returnsAudio_andTheTextIsTrimmed() throws Exception {
        voiceOn();
        var res = post("/api/speech", newPatient().token(), Map.of("text", "  Hello there.  "))
                .andExpect(status().isOk())
                .andExpect(content().contentType("audio/mpeg"))
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andReturn().getResponse();
        org.junit.jupiter.api.Assertions.assertArrayEquals(MP3, res.getContentAsByteArray());
        verify(speech).synthesize("Hello there.");
    }

    @Test
    void status_reportsWhetherVoiceIsConfigured() throws Exception {
        String token = newPatient().token();
        when(speech.enabled()).thenReturn(false);
        get("/api/speech/status", token).andExpect(jsonPath("$.enabled").value(false));
        when(speech.enabled()).thenReturn(true);
        get("/api/speech/status", token).andExpect(jsonPath("$.enabled").value(true));
    }

    @Test
    void notConfigured_is503_andNothingIsSynthesised() throws Exception {
        when(speech.enabled()).thenReturn(false);
        post("/api/speech", newPatient().token(), Map.of("text", "Hi"))
                .andExpect(status().isServiceUnavailable());
        verify(speech, never()).synthesize(anyString());
    }

    @Test
    void providerFailure_is502_andNeverEchoesTheText() throws Exception {
        when(speech.enabled()).thenReturn(true);
        when(speech.synthesize(anyString())).thenThrow(new SpeechClient.SpeechException("boom", null));
        post("/api/speech", newPatient().token(), Map.of("text", "my secret symptoms"))
                .andExpect(status().isBadGateway())
                .andExpect(content().string(not(containsString("secret"))));
    }

    @Test
    void input_isValidated() throws Exception {
        voiceOn();
        String token = newPatient().token();
        post("/api/speech", token, Map.of("text", "   ")).andExpect(status().isBadRequest());
        post("/api/speech", token, Map.of("text", "x".repeat(SpeechController.MAX_CHARS + 1)))
                .andExpect(status().isBadRequest());
        postRaw("/api/speech", token, "{}").andExpect(status().isBadRequest());
        verify(speech, never()).synthesize(anyString());
    }

    @Test
    void onlyVerifiedPatients_mayUseIt() throws Exception {
        voiceOn();
        post("/api/speech", null, Map.of("text", "Hi")).andExpect(status().isUnauthorized());
        post("/api/speech", admin().token(), Map.of("text", "Hi")).andExpect(status().isForbidden());
        post("/api/speech", newUnverifiedPatient().token(), Map.of("text", "Hi")).andExpect(status().isForbidden());
        verify(speech, never()).synthesize(anyString());
    }

    @Test
    void rateLimit_isPerUser() throws Exception {
        voiceOn();
        String a = newPatient().token();
        String b = newPatient().token();
        for (int i = 0; i < 3; i++) {
            post("/api/speech", a, Map.of("text", "Hi")).andExpect(status().isOk());
        }
        post("/api/speech", a, Map.of("text", "Hi")).andExpect(status().isTooManyRequests());
        post("/api/speech", b, Map.of("text", "Hi")).andExpect(status().isOk());
    }
}
