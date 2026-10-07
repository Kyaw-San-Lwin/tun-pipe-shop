export default function StepIndicator({ steps, currentStep, onStep }) {
  const total = steps.length;
  return (
    <nav aria-label="Progress" className="mb-8">
      <ol role="list" className="flex items-center justify-between">
        {steps.map((step, index) => {
          const isActive = index === currentStep;
          const isComplete = index < currentStep;
          const isLast = index === total - 1;
          let circleClass = "bg-slate-200 text-slate-600 ring-2 ring-transparent";
          let lineClass = "bg-slate-200";
          if (isComplete) {
            circleClass = "bg-blue-600 text-white ring-2 ring-blue-600";
            lineClass = "bg-blue-600";
          } else if (isActive) {
            circleClass = "bg-blue-600 text-white ring-2 ring-blue-200";
            lineClass = "bg-slate-200";
          }
          return (
            <li key={step.label} className="flex items-center">
              <button
                type="button"
                onClick={() => onStep && onStep(index)}
                disabled={!onStep || !isComplete}
                className={`
                  flex h-8 w-8 items-center justify-center rounded-full font-semibold
                  focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2
                  ${circleClass}
                `}
                aria-current={isActive ? "step" : undefined}
              >
                {step.icon ? step.icon : index + 1}
              </button>
              <span
                className={`ml-2 text-sm font-medium ${isActive || isComplete ? "text-slate-800" : "text-slate-500"}`}
              >
                {step.label}
              </span>
              {!isLast && <hr className={`ml-2 h-0.5 w-12 ${lineClass}`} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
