'use client';

import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { posApi, storePosCsrfToken } from '@/lib/posApi';
import { ApiError } from '@/lib/api';

const PIN_LENGTH = 4;
const NUMPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];

export default function LoginPage() {
  const router = useRouter();
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function pressKey(key: string) {
    if (key === '' || submitting) return;
    setError(null);
    if (key === '⌫') {
      setPin((p) => p.slice(0, -1));
      return;
    }
    setPin((p) => (p.length < PIN_LENGTH ? p + key : p));
  }

  async function handleConnexion() {
    if (pin.length !== PIN_LENGTH || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await posApi<{ employee: { id: string; name: string; role: string } }>(
        commerceSlug,
        '/auth/login',
        { method: 'POST', body: { pin } },
      );
      const meRes = await fetch(`/api/pos/${commerceSlug}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      const meJson = (await meRes.json()) as { csrfToken?: string };
      if (meJson.csrfToken) storePosCsrfToken(meJson.csrfToken);
      router.push(`/pos/${commerceSlug}/vente`);
    } catch (err) {
      setPin('');
      if (err instanceof ApiError && err.code === 'LOCKED_OUT') {
        setError('Compte temporairement verrouillé. Contactez votre patron.');
      } else {
        setError('Code incorrect.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="bg-background flex min-h-screen flex-col items-center">
      <div className="flex w-full max-w-sm flex-col items-center px-6">
        <div className="flex flex-col items-center pb-8 pt-16">
          <div className="bg-primary mb-4 flex h-16 w-16 items-center justify-center rounded-xl">
            <span className="font-headings text-2xl font-bold text-primary-foreground">R</span>
          </div>
          <h1 className="font-headings text-2xl font-bold text-foreground">Recette243</h1>
          <p className="mt-1 text-sm text-muted-foreground">Dépôt Mbote — Kinshasa</p>
        </div>

        <div className="flex w-full flex-1 flex-col items-center gap-6">
          <p className="text-base font-medium text-foreground">Entrez votre code d&rsquo;accès</p>

          <div className="flex gap-4" aria-hidden="true">
            {Array.from({ length: PIN_LENGTH }).map((_, i) => (
              <div
                key={i}
                className={
                  i < pin.length
                    ? 'bg-primary h-4 w-4 rounded-full'
                    : 'h-4 w-4 rounded-full border-2 border-muted-foreground'
                }
              />
            ))}
          </div>

          {error && <p className="text-accent text-sm font-medium">{error}</p>}

          <div className="mt-2 grid w-full max-w-xs grid-cols-3 gap-3">
            {NUMPAD_KEYS.map((key, idx) => (
              <button
                key={idx}
                type="button"
                disabled={key === ''}
                onClick={() => pressKey(key)}
                aria-label={key === '⌫' ? 'Effacer' : key === '' ? undefined : `Chiffre ${key}`}
                className={
                  key === ''
                    ? 'h-16'
                    : key === '⌫'
                      ? 'font-headings bg-muted text-muted-foreground flex h-16 items-center justify-center rounded-lg text-2xl font-bold active:opacity-80'
                      : 'font-headings bg-surface border-border text-foreground flex h-16 items-center justify-center rounded-lg border text-2xl font-bold active:opacity-80'
                }
              >
                {key}
              </button>
            ))}
          </div>

          <div className="w-full max-w-xs">
            <Button
              size="lg"
              onClick={handleConnexion}
              disabled={pin.length !== PIN_LENGTH || submitting}
            >
              Connexion
            </Button>
          </div>
          <p className="pb-8 text-xs text-muted-foreground">
            Code oublié ? Contactez votre patron.
          </p>
        </div>
      </div>
    </div>
  );
}
