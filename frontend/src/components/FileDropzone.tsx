import { useRef, useState } from 'react';

interface FileDropzoneProps {
  fileName: string | null;
  onFile: (file: File) => void;
  accept?: string;
}

export function FileDropzone({ fileName, onFile, accept = '.csv,.txt,text/csv,text/plain' }: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onFile(f);
      }}
      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
        dragging ? 'border-brand-600 bg-brand-50' : 'border-line hover:border-brand-600/60'
      }`}
      onClick={() => inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
    >
      <input
        id="leads-file"
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = ''; // allow re-selecting the same file
        }}
      />
      <svg className="mb-2 h-6 w-6 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
      </svg>
      <p className="text-sm font-semibold">{fileName ?? 'Upload a CSV or text file of leads'}</p>
      <p className="text-xs text-muted">{fileName ? 'Click to replace' : 'Drag and drop, or click to browse'}</p>
    </div>
  );
}
