import { Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  createEcCouncilTextResource,
  uploadEcCouncilFiles,
  type UploadResourceResponseItem,
} from '../../services/eccouncilApi';

interface ResourceUploadModalProps {
  isOpen: boolean;
  initialMode: 'files' | 'text';
  onClose: () => void;
  onUploaded: () => Promise<void>;
}

export function ResourceUploadModal({
  isOpen,
  initialMode,
  onClose,
  onUploaded,
}: ResourceUploadModalProps) {
  const [mode, setMode] = useState<'files' | 'text'>(initialMode);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [description, setDescription] = useState('');
  const [filename, setFilename] = useState('lab-notes.md');
  const [textContent, setTextContent] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<UploadResourceResponseItem[] | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setError(null);
      setResults(null);
    }
  }, [isOpen, initialMode]);

  if (!isOpen) {
    return null;
  }

  const handleFileUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) {
      setError('Select one or more documents, scripts, or screenshots.');
      return;
    }
    setUploading(true);
    setError(null);
    setResults(null);
    try {
      const response = await uploadEcCouncilFiles({
        files: selectedFiles,
        description: description.trim() || undefined,
      });
      setResults(response.results);
      setSelectedFiles([]);
      setDescription('');
      await onUploaded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleTextUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textContent.trim()) {
      setError('Paste resource content, commands, or script code first.');
      return;
    }
    setUploading(true);
    setError(null);
    setResults(null);
    try {
      const item = await createEcCouncilTextResource({
        filename: filename.trim() || 'technical-notes.md',
        content: textContent,
        description: description.trim() || undefined,
      });
      setResults([item]);
      setTextContent('');
      setDescription('');
      await onUploaded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save resource.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="eccouncil-upload-title"
    >
      <div className="w-full max-w-xl rounded-xl border border-slate-800 bg-[#111723] p-6">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
          <h2
            id="eccouncil-upload-title"
            className="font-display text-base font-semibold text-slate-100"
          >
            Upload Technical File or Script
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex gap-1 rounded-lg bg-[#0B0F17] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('files');
              setError(null);
              setResults(null);
            }}
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'files'
                ? 'bg-[#172133] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Upload Files (PDF, DOCX, Code, OCR)
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('text');
              setError(null);
              setResults(null);
            }}
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'text'
                ? 'bg-[#172133] text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Paste Script / Notes
          </button>
        </div>

        {mode === 'files' ? (
          <form onSubmit={handleFileUpload} className="mt-4 space-y-4">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 bg-[#0B0F17] px-4 py-6 text-center hover:border-slate-500">
              <Upload className="h-6 w-6 text-slate-400" />
              <span className="mt-2 text-xs font-medium text-slate-200">
                Select PDF guides, DOCX manuals, scripts, or terminal screenshots
              </span>
              <span className="mt-1 text-[11px] text-slate-500">
                Supports PDF, DOCX, TXT, MD, CSV, JSON, PY, SH, PS1, JS, PNG, JPG
              </span>
              <input
                type="file"
                multiple
                onChange={(e) => setSelectedFiles(Array.from(e.target.files || []))}
                className="sr-only"
              />
            </label>

            {selectedFiles.length > 0 && (
              <div className="space-y-1 text-xs text-slate-300">
                {selectedFiles.map((f) => (
                  <div
                    key={`${f.name}-${f.size}`}
                    className="flex items-center justify-between border-b border-slate-800/60 py-1"
                  >
                    <span className="truncate font-mono">{f.name}</span>
                    <span className="text-slate-500 tabular-nums shrink-0">
                      {Math.max(1, Math.round(f.size / 1024))} KB
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div>
              <label
                htmlFor="upload-desc"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Optional Resource Context
              </label>
              <input
                id="upload-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g., Module 04 Enumeration Guide or Lab 3 Script"
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-800 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] disabled:opacity-50"
              >
                {uploading ? 'Extracting & Indexing...' : 'Upload & Index'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleTextUpload} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="paste-filename"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Filename (extension determines script/language parser)
              </label>
              <input
                id="paste-filename"
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="enum_smb.py or module_notes.md"
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-[#76B900] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="paste-content"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Resource Content / Script Code
              </label>
              <textarea
                id="paste-content"
                rows={7}
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="Paste methodology steps, lab walkthroughs, commands, or script source code..."
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#76B900] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-800 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="rounded-lg bg-[#76B900] px-4 py-2 text-xs font-semibold text-[#081004] hover:bg-[#84CC00] disabled:opacity-50"
              >
                {uploading ? 'Indexing...' : 'Save & Index'}
              </button>
            </div>
          </form>
        )}

        {error && (
          <p className="mt-3 text-xs text-red-400" role="alert">
            {error}
          </p>
        )}

        {results && (
          <div className="mt-4 space-y-2 border-t border-slate-800/80 pt-3 text-xs">
            {results.map((item) => (
              <div
                key={item.resource.id}
                className="rounded-lg border border-slate-800 bg-[#0B0F17] p-3"
              >
                <div className="flex items-center justify-between gap-2 font-medium text-slate-100">
                  <span className="truncate font-mono">{item.resource.filename}</span>
                  <span
                    className={
                      item.resource.processingStatus === 'processed'
                        ? 'text-[#76B900]'
                        : 'text-red-400'
                    }
                  >
                    {item.resource.processingStatus === 'processed'
                      ? 'Indexed'
                      : 'Processing Failed'}
                  </span>
                </div>
                {item.resource.processingError ? (
                  <p className="mt-1 text-red-300">{item.resource.processingError}</p>
                ) : (
                  <p className="mt-1 text-slate-400 tabular-nums">
                    {item.chunksIndexed} chunks · {item.methodologiesExtracted} methodologies ·{' '}
                    {item.scriptsExtracted} scripts · {item.commandsExtracted} commands
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
