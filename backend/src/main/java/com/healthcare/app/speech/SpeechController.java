package com.healthcare.app.speech;

import com.healthcare.app.auth.VerifiedEmailGuard;
import com.healthcare.app.chat.ChatRateLimiter;
import com.healthcare.app.exception.ApiException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** Gives the AI doctor avatar its voice. Patients only; the text is never logged or stored. */
@RestController
@RequestMapping("/api/speech")
@Tag(name = "Speech", description = "Text-to-speech for the AI doctor avatar")
public class SpeechController {

    private static final Logger log = LoggerFactory.getLogger(SpeechController.class);
    public static final int MAX_CHARS = 600;

    public record SpeakRequest(@NotBlank @Size(max = MAX_CHARS) String text) {
    }

    private final SpeechClient speech;
    private final ChatRateLimiter limiter;
    private final VerifiedEmailGuard verified;

    public SpeechController(SpeechClient speech, VerifiedEmailGuard verified,
                            @Value("${app.speech.rate-limit-per-minute:60}") int perMinute) {
        this.speech = speech;
        this.verified = verified;
        // one request per spoken sentence, so the limit is higher than the chat's; same sliding-window logic
        this.limiter = new ChatRateLimiter(perMinute);
    }

    @GetMapping("/status")
    @Operation(summary = "Whether server-side voice is configured (otherwise the browser's own voice is used)")
    @PreAuthorize("hasRole('PATIENT')")
    public Map<String, Boolean> status() {
        return Map.of("enabled", speech.enabled());
    }

    @PostMapping(produces = "audio/mpeg")
    @Operation(summary = "Speak a short text, returns MP3 audio (patients only)")
    @PreAuthorize("hasRole('PATIENT')")
    public ResponseEntity<byte[]> speak(@Valid @RequestBody SpeakRequest req, Authentication auth) {
        verified.require(auth);
        if (!speech.enabled()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Voice is not configured on this server.");
        }
        if (!limiter.tryAcquire(auth.getName())) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many voice requests. Please wait a moment.");
        }
        try {
            byte[] audio = speech.synthesize(req.text().trim());
            return ResponseEntity.ok()
                    .contentType(MediaType.valueOf("audio/mpeg"))
                    .cacheControl(CacheControl.noStore())
                    .body(audio);
        } catch (SpeechClient.SpeechException e) {
            log.warn("Voice provider failed: {}", e.getCause() == null ? "no audio" : e.getCause().getClass().getSimpleName());
            throw new ApiException(HttpStatus.BAD_GATEWAY, "The voice is unavailable right now.");
        }
    }
}
