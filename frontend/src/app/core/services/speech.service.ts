import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_URL } from '../api.config';

/** Server-side text-to-speech for the AI doctor (the API key never reaches the browser). */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_URL);

  status(): Observable<{ enabled: boolean }> {
    return this.http.get<{ enabled: boolean }>(`${this.api}/speech/status`);
  }

  synthesize(text: string): Observable<Blob> {
    return this.http.post(`${this.api}/speech`, { text }, { responseType: 'blob' });
  }
}
