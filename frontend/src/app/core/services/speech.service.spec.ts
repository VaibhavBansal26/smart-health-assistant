import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_URL } from '../api.config';
import { SpeechService } from './speech.service';

const API = 'http://api.test';

describe('SpeechService', () => {
  let service: SpeechService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: API_URL, useValue: API }],
    });
    service = TestBed.inject(SpeechService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('asks whether server voice is configured', () => {
    let enabled: boolean | undefined;
    service.status().subscribe((s) => (enabled = s.enabled));
    const req = http.expectOne(`${API}/speech/status`);
    expect(req.request.method).toBe('GET');
    req.flush({ enabled: true });
    expect(enabled).toBeTrue();
  });

  it('posts the text and receives audio as a blob', () => {
    let blob: Blob | undefined;
    service.synthesize('Hello').subscribe((b) => (blob = b));
    const req = http.expectOne(`${API}/speech`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ text: 'Hello' });
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['x'], { type: 'audio/mpeg' }));
    expect(blob?.size).toBe(1);
  });
});
