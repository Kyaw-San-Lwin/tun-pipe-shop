export default function LoadingState({ text = "Loading...", className = "" }) {
  return (
    <div className={`flex flex-col items-center justify-center py-12 text-center text-slate-500 ${className}`} role="status" aria-live="polite" aria-busy="true">
      <span aria-hidden="true" className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-600 motion-reduce:animate-none" />
      <p className="mt-4 text-sm text-slate-600">{text}</p>
    </div>
  );
}
