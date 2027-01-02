/**
 * The sign-in page, and the only thing anyone sees until they sign in.
 */

import { TwoFactorStep } from "@/components/TwoFactorStep";
import { useGoogleSignIn } from "@/hooks/useGoogleSignIn";
import { isNative } from "@/lib/native";
import { useEffect, useRef } from "react";

export function Login() {
  const signIn = useGoogleSignIn();
  const buttonHost = useRef<HTMLDivElement>(null);
  const native = isNative();

  // In a browser Google draws its own button; on the phone the plain button
  // below opens the native account picker instead.
  useEffect(() => {
    if (signIn.available && !native) signIn.renderButton(buttonHost.current);
    // renderButton changes identity with the client id only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signIn.available, native, Boolean(signIn.secondStep)]);

  if (signIn.secondStep) {
    return (
      <main className="login-screen">
        <div className="login-card">
          <TwoFactorStep signIn={signIn} />
        </div>
      </main>
    );
  }

  return (
    <main className="login-screen" aria-labelledby="login-title">
      <div className="login-card">
        <p className="login-kicker">personal tracker</p>
        <h1 id="login-title">
          Welcome <em>back.</em>
        </h1>
        <p className="login-lede">
          Sign in to open your journal. You will see the same entries on your
          phone, laptop and tablet.
        </p>

        {native ? (
          <button
            type="button"
            className="login-google"
            onClick={() => void signIn.signIn()}
            disabled={signIn.busy}
          >
            {signIn.busy ? "Signing in…" : "Continue with Google"}
          </button>
        ) : (
          <div className="login-google-host" ref={buttonHost} />
        )}

        {signIn.error ? (
          <p className="login-error" role="alert">
            {signIn.error}
          </p>
        ) : null}

        {!signIn.checking && !signIn.available ? (
          <p className="login-error" role="alert">
            Sign-in is unavailable right now. Check your connection and reload.
          </p>
        ) : null}
      </div>
    </main>
  );
}
