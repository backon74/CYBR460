"use client";
import { Component, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";

/**
 * Section-level error boundary: if one card ever fails to render, only that card shows a short
 * message with a retry button; the rest of the page keeps working. Nothing about the error is shown.
 */
export class Safe extends Component<{ children: ReactNode; label?: string }, { failed: boolean; key: number }> {
  state = { failed: false, key: 0 };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: Error) {
    console.error(`[ui] section "${this.props.label ?? "section"}" failed:`, e.message);
  }
  render() {
    if (this.state.failed)
      return (
        <div className="card flex items-center justify-between gap-3 rounded-[22px] p-5 text-[14px] text-ink-2">
          <span>This section couldn&apos;t load.</span>
          <button onClick={() => this.setState((s) => ({ failed: false, key: s.key + 1 }))} className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-medium text-white">
            <RotateCcw className="size-3.5" /> Reload this section
          </button>
        </div>
      );
    return <div key={this.state.key} className="contents">{this.props.children}</div>;
  }
}
