import { Component, type ReactNode } from "react";
import { Button } from "./ui/Button";

/** Keeps one broken screen (or a chunk missing after a deploy) from blanking the app. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface px-6 py-14 text-center">
        <div className="text-base font-semibold">Səhifə açılmadı</div>
        <p className="max-w-md text-sm text-muted">Sistem yenilənmiş ola bilər. Səhifəni yenidən yükləyin.</p>
        <Button onClick={() => window.location.reload()}>Yenidən yüklə</Button>
      </div>
    );
  }
}
