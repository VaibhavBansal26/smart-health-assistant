package com.healthcare.app.speech;

/** Turns a short piece of text into spoken audio (MP3). Behind an interface so tests never call a real service. */
public interface SpeechClient {

    /** False when no voice provider is configured; the app then falls back to the browser's own voice. */
    boolean enabled();

    /** @throws SpeechException when the provider fails; the text is never included in the message (it is health data). */
    byte[] synthesize(String text);

    class SpeechException extends RuntimeException {
        public SpeechException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
