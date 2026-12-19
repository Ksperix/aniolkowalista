'use client';

import { useEffect, useRef, useState, useCallback } from 'react';

const ITEM_HEIGHT = 76; // wysokość pojedynczego wiersza na bębnie loterii (px)
const MIN_SPIN_MS = 2000; // minimalny czas szybkiego kręcenia przed hamowaniem
const SPIN_SPEED_PX_MS = 1.25; // docelowa prędkość przewijania (px/ms)
const EXTRA_SLOTS_ON_LAND = 14; // ile pozycji dalej zatrzyma się bęben

function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

export default function HomePage() {
  // Kroki: 'form' | 'confirm' | 'drawing' | 'result'
  const [step, setStep] = useState('form');

  const [participants, setParticipants] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState('');

  const [selectedName, setSelectedName] = useState('');
  const [email, setEmail] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [formError, setFormError] = useState('');

  const [drawResult, setDrawResult] = useState(null);
  const [reelLocked, setReelLocked] = useState(false);
  const [reelRender, setReelRender] = useState({ scrollPx: 0, slots: [] });

  const rafRef = useRef(null);
  const revealTimeoutRef = useRef(null);
  const confettiRef = useRef(null);
  const stripRef = useRef([]);
  const poolRef = useRef([]);

  const loadParticipants = useCallback(async () => {
    setLoadingList(true);
    setListError('');
    try {
      const res = await fetch('/api/loteria', { cache: 'no-store' });
      const data = await res.json();
      if (!data.ok) {
        setListError(data.message || 'Nie udało się pobrać listy uczestników.');
      } else {
        setParticipants(Array.isArray(data.participants) ? data.participants : []);
      }
    } catch {
      setListError('Brak połączenia z serwerem. Odśwież stronę i spróbuj ponownie.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadParticipants();
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (revealTimeoutRef.current) clearTimeout(revealTimeoutRef.current);
    };
  }, [loadParticipants]);

  // Lekkie konfetti na kanwie przy pokazaniu wyniku
  const launchConfetti = useCallback(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = confettiRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = (canvas.width = window.innerWidth);
    const height = (canvas.height = window.innerHeight);

    const colors = ['#c69236', '#e5c787', '#1e2943', '#7ea1d9', '#f2e0c8', '#d97757'];
    const particles = Array.from({ length: 68 }, () => ({
      x: width / 2 + (Math.random() - 0.5) * 90,
      y: height * 0.36,
      vx: (Math.random() - 0.5) * 11,
      vy: -6 - Math.random() * 8,
      size: 6 + Math.random() * 5,
      color: colors[Math.floor(Math.random() * colors.length)],
      rotation: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.25,
      alpha: 1,
    }));

    const start = performance.now();
    const tick = (now) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, width, height);

      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.26;
        p.vx *= 0.99;
        p.rotation += p.vr;
        if (elapsed > 1400) {
          p.alpha = Math.max(0, 1 - (elapsed - 1400) / 800);
        }
        if (p.alpha > 0 && p.y < height + 30) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
          ctx.restore();
        }
      }

      if (alive && elapsed < 2600) {
        requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };
    requestAnimationFrame(tick);
  }, []);

  // Rozszerza wirtualną taśmę bębna o kolejne przetasowane imiona
  const ensureStripLength = (minLength) => {
    const pool = poolRef.current;
    if (!pool.length) return;
    while (stripRef.current.length < minLength) {
      const batch = shuffle(pool);
      const last = stripRef.current[stripRef.current.length - 1];
      if (batch.length > 1 && batch[0] === last) {
        [batch[0], batch[1]] = [batch[1], batch[0]];
      }
      stripRef.current.push(...batch);
    }
  };

  // Przejście z kroku 1 -> krok 2 (walidacja)
  const handleProceedToConfirm = (e) => {
    e.preventDefault();
    setFormError('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!selectedName) {
      setFormError('Najpierw wybierz swoje imię z listy.');
      return;
    }

    const participant = participants.find((p) => p.name === selectedName);
    if (participant && participant.drawn) {
      setFormError('Ta osoba już wylosowała swojego odbiorcę.');
      return;
    }

    if (!isValidEmail(trimmedEmail)) {
      setFormError('Wpisz poprawny adres e-mail (np. jan@gmail.com).');
      return;
    }

    setEmail(trimmedEmail);
    setConfirmed(false);
    setStep('confirm');
  };

  // Start losowania + natychmiastowa animacja loterii
  const handleStartDraw = async () => {
    if (!confirmed) return;

    setFormError('');
    setReelLocked(false);
    setDrawResult(null);
    setStep('drawing');

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Budujemy pulę imion do przewijania (bez osoby losującej)
    const others = participants
      .map((p) => p.name)
      .filter((n) => n.toLowerCase() !== selectedName.toLowerCase());
    poolRef.current = others.length ? others : ['•••'];
    stripRef.current = [];
    ensureStripLength(40);

    let scrollPx = 0;
    let lastTime = performance.now();
    const spinStartTime = lastTime;

    let apiDone = false;
    let apiSuccessData = null;
    let apiErrorMsg = '';
    let phase = 'spinning'; // 'spinning' | 'landing'
    let landStartTime = 0;
    let landStartPx = 0;
    let landTargetPx = 0;
    let landDurationMs = 2400;

    // Natychmiastowe wysłanie żądania do backendu (losowanie działa w tle najszybciej jak się da)
    const requestPromise = (async () => {
      try {
        const res = await fetch('/api/loteria', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: selectedName,
            email: email.trim().toLowerCase(),
            confirmed: true,
          }),
        });
        const data = await res.json();
        if (!data.ok) {
          apiErrorMsg = data.message || 'Nie udało się zakończyć losowania.';
        } else {
          apiSuccessData = data;
        }
      } catch {
        apiErrorMsg = 'Problem z połączeniem. Sprawdź skrzynkę mailową, zanim spróbujesz ponownie.';
      } finally {
        apiDone = true;
      }
    })();

    const minSpin = prefersReduced ? 650 : MIN_SPIN_MS;
    const extraSlots = prefersReduced ? 4 : EXTRA_SLOTS_ON_LAND;

    const animate = (now) => {
      const dt = Math.min(48, now - lastTime);
      lastTime = now;

      if (apiDone && apiErrorMsg) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        setFormError(apiErrorMsg);
        setConfirmed(false);
        setStep('form');
        loadParticipants();
        return;
      }

      if (phase === 'spinning') {
        const elapsed = now - spinStartTime;
        // Delikatny rozbieg -> stała szybka prędkość przewijania
        const speedFactor = Math.min(1, elapsed / 420);
        const pxPerMs = 0.25 + speedFactor * (SPIN_SPEED_PX_MS - 0.25);
        scrollPx += dt * pxPerMs;

        const currentIdx = Math.floor(scrollPx / ITEM_HEIGHT);
        ensureStripLength(currentIdx + 24);

        // Gdy backend już odpowiedział i minął minimalny czas kręcenia — przejdź do hamowania
        if (apiDone && apiSuccessData && elapsed >= minSpin) {
          const targetIdx = currentIdx + extraSlots;
          ensureStripLength(targetIdx + 6);

          // Wstawiamy dokładnie wylosowaną osobę na pozycji targetIdx (bez sąsiadujących duplikatów)
          const winner = apiSuccessData.assigned;
          stripRef.current[targetIdx] = winner;
          const fallbackDecoy = poolRef.current.find((n) => n !== winner) || winner;
          if (stripRef.current[targetIdx - 1] === winner) {
            stripRef.current[targetIdx - 1] = fallbackDecoy;
          }
          if (stripRef.current[targetIdx + 1] === winner) {
            stripRef.current[targetIdx + 1] = fallbackDecoy;
          }

          phase = 'landing';
          landStartTime = now;
          landStartPx = scrollPx;
          landTargetPx = targetIdx * ITEM_HEIGHT;
          const distPx = landTargetPx - landStartPx;
          // Dopasowanie czasu hamowania tak, by prędkość początkowa easeOutCubic dokładnie równała się SPIN_SPEED_PX_MS
          landDurationMs = prefersReduced ? 600 : Math.max(1200, (3 * distPx) / SPIN_SPEED_PX_MS);
        }
      } else if (phase === 'landing') {
        const t = Math.min(1, (now - landStartTime) / landDurationMs);
        const eased = easeOutCubic(t);
        scrollPx = landStartPx + (landTargetPx - landStartPx) * eased;

        if (t >= 1) {
          scrollPx = landTargetPx;
          setReelRender({ scrollPx, slots: buildVisibleSlots(scrollPx) });
          setReelLocked(true);

          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate([25, 35, 60]);
          }

          revealTimeoutRef.current = setTimeout(() => {
            setDrawResult(apiSuccessData);
            setStep('result');
            launchConfetti();
          }, 680);
          return;
        }
      }

      setReelRender({ scrollPx, slots: buildVisibleSlots(scrollPx) });
      rafRef.current = requestAnimationFrame(animate);
    };

    const buildVisibleSlots = (px) => {
      const centerIdx = Math.round(px / ITEM_HEIGHT);
      const visible = [];
      for (let idx = centerIdx - 2; idx <= centerIdx + 2; idx++) {
        if (idx < 0) continue;
        const name = stripRef.current[idx] || '';
        const offsetPx = idx * ITEM_HEIGHT - px;
        visible.push({ idx, name, offsetPx });
      }
      return visible;
    };

    setReelRender({ scrollPx: 0, slots: buildVisibleSlots(0) });
    rafRef.current = requestAnimationFrame(animate);
    await requestPromise;
  };

  const handleFinishAndReset = () => {
    setStep('form');
    setSelectedName('');
    setEmail('');
    setConfirmed(false);
    setFormError('');
    setDrawResult(null);
    setReelLocked(false);
    loadParticipants();
  };

  const availableCount = participants.filter((p) => !p.drawn).length;
  const allDrawn = !loadingList && !listError && participants.length > 0 && availableCount === 0;

  return (
    <main className="page-shell">
      <div className="ambient" aria-hidden="true" />
      <canvas ref={confettiRef} className="confetti-canvas" aria-hidden="true" />

      <div className="app-container">
        <header className="brand-header">
          <div className="brand-pill">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 2L14.8 8.8L22 9.5L16.5 14.2L18.2 21.5L12 17.6L5.8 21.5L7.5 14.2L2 9.5L9.2 8.8L12 2Z"
                fill="#c69236"
              />
            </svg>
            Losowanie świąteczne
          </div>
          <h1 className="brand-title">Aniołkowa Lista Podpowiedzi</h1>
          <p className="brand-subtitle">
            Wybierz swoje imię, podaj adres e-mail i wylosuj swoją osobę.
          </p>
        </header>

        {/* KROK 1: Formularz */}
        {step === 'form' && (
          <section className="card" aria-label="Formularz losowania">
            <div className="step-row">
              <span>Krok 1 z 3</span>
              <div className="progress-dots" aria-hidden="true">
                <span className="dot active" />
                <span className="dot" />
                <span className="dot" />
              </div>
            </div>

            {listError && (
              <div className="alert alert-error" role="alert">
                {listError}
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ minHeight: 40, fontSize: 13.5 }}
                    onClick={loadParticipants}
                  >
                    Spróbuj ponownie
                  </button>
                </div>
              </div>
            )}

            {formError && (
              <div className="alert alert-error" role="alert">
                {formError}
              </div>
            )}

            {allDrawn ? (
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                <div className="alert alert-success" style={{ marginBottom: 16 }}>
                  Wszystkie {participants.length} osoby wzięły już udział w losowaniu!
                </div>
                <p className="tip-note" style={{ marginBottom: 0 }}>
                  Sprawdź swoją skrzynkę e-mail (również folder Spam), aby przypomnieć sobie
                  wylosowaną osobę.
                </p>
              </div>
            ) : (
              <form onSubmit={handleProceedToConfirm} noValidate>
                <div className="field">
                  <label className="field-label" htmlFor="person-select">
                    <span>Kim jesteś?</span>
                    {!loadingList && participants.length > 0 && (
                      <span className="status-chip">
                        Wolnych: {availableCount} / {participants.length}
                      </span>
                    )}
                  </label>

                  {loadingList ? (
                    <div className="skeleton" aria-label="Ładowanie listy uczestników" />
                  ) : (
                    <div className="select-wrap">
                      <select
                        id="person-select"
                        className="control"
                        value={selectedName}
                        onChange={(e) => {
                          setSelectedName(e.target.value);
                          setFormError('');
                        }}
                        disabled={participants.length === 0 || Boolean(listError)}
                        required
                      >
                        <option value="">Wybierz swoje imię…</option>
                        {participants.map((p) => (
                          <option key={p.name} value={p.name} disabled={p.drawn}>
                            {p.name}
                            {p.drawn ? ' — już wylosowano' : ''}
                          </option>
                        ))}
                      </select>
                      <svg
                        className="select-chevron"
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M6 9L12 15L18 9"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>
                  )}
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="email-input">
                    Twój adres e-mail
                  </label>
                  <input
                    id="email-input"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className="control"
                    placeholder="np. andrzej@gmail.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setFormError('');
                    }}
                    disabled={loadingList || Boolean(listError)}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={loadingList || Boolean(listError) || participants.length === 0}
                >
                  Sprawdź dane i przejdź dalej
                </button>
              </form>
            )}
          </section>
        )}

        {/* KROK 2: Potwierdzenie danych */}
        {step === 'confirm' && (
          <section className="card" aria-label="Potwierdzenie danych">
            <div className="step-row">
              <span>Krok 2 z 3</span>
              <div className="progress-dots" aria-hidden="true">
                <span className="dot done" />
                <span className="dot active" />
                <span className="dot" />
              </div>
            </div>

            <div className="summary-box">
              <div className="summary-item">
                <span className="summary-label">Twoje imię</span>
                <span className="summary-value">{selectedName}</span>
              </div>
              <div className="summary-item">
                <span className="summary-label">Twój adres e-mail</span>
                <span className="summary-value">{email}</span>
              </div>
            </div>

            <p className="confirm-note">
              Na podany adres wyślemy automatyczne potwierdzenie wylosowanej osoby. Losowanie jest
              jednorazowe i nie można go cofnąć.
            </p>

            <label className="check-card" htmlFor="confirm-checkbox">
              <input
                id="confirm-checkbox"
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>Potwierdzam, że moje imię oraz adres e-mail są poprawne.</span>
            </label>

            <div className="btn-stack">
              <button
                type="button"
                className="btn btn-gold"
                disabled={!confirmed}
                onClick={handleStartDraw}
              >
                Losuj swoją osobę
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStep('form')}
              >
                Wróć i popraw dane
              </button>
            </div>
          </section>
        )}

        {/* KROK 3: Animacja loterii */}
        {step === 'drawing' && (
          <section className="card reel-stage" aria-live="polite" aria-label="Trwa losowanie">
            <div className="step-row" style={{ width: '100%' }}>
              <span>Krok 3 z 3</span>
              <div className="progress-dots" aria-hidden="true">
                <span className="dot done" />
                <span className="dot done" />
                <span className="dot active" />
              </div>
            </div>

            <h2 className="reel-heading">
              {reelLocked ? 'Mamy to!' : 'Losujemy Twoją osobę…'}
            </h2>
            <p className="reel-sub">
              {reelLocked
                ? 'Zapisujemy wynik i wysyłamy potwierdzenie.'
                : `Chwileczkę, ${selectedName} — bęben właśnie się kręci.`}
            </p>

            <div className={`reel-viewport${reelLocked ? ' locked' : ''}`}>
              <div className="reel-highlight" aria-hidden="true" />
              {reelRender.slots.map((slot) => {
                const dist = Math.abs(slot.offsetPx / ITEM_HEIGHT);
                const opacity = Math.max(0.14, 1 - dist * 0.56);
                const scale = Math.max(0.84, 1 - dist * 0.085);
                const topPx = ITEM_HEIGHT + slot.offsetPx;
                return (
                  <div
                    key={slot.idx}
                    className="reel-slot"
                    style={{
                      transform: `translate3d(0, ${topPx}px, 0) scale(${scale})`,
                      opacity,
                    }}
                  >
                    {slot.name}
                  </div>
                );
              })}
            </div>

            <p className="reel-footer-hint">
              {!reelLocked && <span className="spinner-dot" aria-hidden="true" />}
              {reelLocked ? 'Przygotowujemy podsumowanie…' : 'Nie zamykaj tej strony'}
            </p>
          </section>
        )}

        {/* KROK 4: Wynik */}
        {step === 'result' && drawResult && (
          <section className="card result-card" aria-label="Wynik losowania">
            <div className="result-badge">✓ Losowanie zakończone</div>
            <p className="result-label">
              {drawResult.person}, Twoja wylosowana osoba to:
            </p>

            <div className="winner-box">
              <div className="winner-tag">Osoba przypisana</div>
              <h2 className="winner-name">{drawResult.assigned}</h2>
            </div>

            {drawResult.emailSent ? (
              <div className="alert alert-success">
                Potwierdzenie zostało wysłane na adres <strong>{email}</strong>. Jeśli nie widzisz
                wiadomości, zajrzyj do folderu Spam lub Oferty.
              </div>
            ) : (
              <div className="alert alert-warn">
                {drawResult.emailWarning ||
                  'Losowanie zostało zapisane, ale nie udało się wysłać maila. Zrób zrzut ekranu dla pewności.'}
              </div>
            )}

            <p className="tip-note">
              Zachowaj ten wynik w tajemnicy i dla pewności zrób zrzut ekranu.
            </p>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleFinishAndReset}
            >
              Gotowe — wróć na start
            </button>
          </section>
        )}

        <p className="footer-note">Aniołkowa Lista Podpowiedzi</p>
      </div>
    </main>
  );
}
