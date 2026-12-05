import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  FileText,
  KeyRound,
  Loader2,
  LogOut,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  debugHybridRetrieval,
  deleteKnowledgeDocument,
  fetchHealthStatus,
  ingestKnowledgeNote,
  listKnowledgeDocuments,
  seedPortfolioKnowledge,
  uploadKnowledgeFile,
  verifyAdminPassphrase,
  type HealthStatus,
  type IngestSummaryResponse,
  type RetrieveDebugResponse,
} from '@/lib/rag/apiClient';
import type { RagDocumentRecord, SourceType } from '@/lib/rag/types';

const SESSION_KEY = 'aj_rag_admin_token';

const SOURCE_TYPE_OPTIONS: { value: SourceType; label: string }[] = [
  { value: 'resume', label: 'Resume / CV' },
  { value: 'bio', label: 'Personal Bio & Details' },
  { value: 'project_note', label: 'Project Deep-Dive' },
  { value: 'faq', label: 'Recruiter FAQ' },
  { value: 'portfolio_sync', label: 'Portfolio Sync' },
];

const KnowledgeAdmin = () => {
  const [token, setToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [passphraseInput, setPassphraseInput] = useState('');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [documents, setDocuments] = useState<RagDocumentRecord[]>([]);
  const [isLoadingDocs, setIsLoadingDocs] = useState(false);
  const [isSyncingPortfolio, setIsSyncingPortfolio] = useState(false);

  // File uploader state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadSourceType, setUploadSourceType] = useState<SourceType>('resume');
  const [uploadTags, setUploadTags] = useState('');
  const [replaceSameTitle, setReplaceSameTitle] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [lastIngestSummary, setLastIngestSummary] =
    useState<IngestSummaryResponse | null>(null);

  // Manual note/FAQ editor state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteSourceType, setNoteSourceType] = useState<SourceType>('faq');
  const [noteTags, setNoteTags] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  // Live retrieval debugger state
  const [debugQuery, setDebugQuery] = useState('');
  const [debugSourceFilter, setDebugSourceFilter] = useState<string>('');
  const [isDebugging, setIsDebugging] = useState(false);
  const [debugResult, setDebugResult] = useState<RetrieveDebugResponse | null>(
    null,
  );

  const loadHealth = useCallback(async () => {
    try {
      const h = await fetchHealthStatus();
      setHealth(h);
    } catch {
      // Health check non-fatal
    }
  }, []);

  const loadDocuments = useCallback(async (activeToken: string) => {
    setIsLoadingDocs(true);
    try {
      const docs = await listKnowledgeDocuments(activeToken);
      setDocuments(docs);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Failed to load indexed documents.',
      );
    } finally {
      setIsLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    let active = true;
    const checkStored = async () => {
      if (!token) {
        if (active) {
          setIsAuthenticated(false);
          setIsCheckingAuth(false);
        }
        return;
      }
      try {
        const valid = await verifyAdminPassphrase(token);
        if (active) {
          setIsAuthenticated(valid);
          if (valid) {
            void loadDocuments(token);
          } else {
            sessionStorage.removeItem(SESSION_KEY);
            setToken('');
          }
        }
      } catch {
        if (active) {
          setIsAuthenticated(false);
          sessionStorage.removeItem(SESSION_KEY);
          setToken('');
        }
      } finally {
        if (active) setIsCheckingAuth(false);
      }
    };
    void checkStored();
    return () => {
      active = false;
    };
  }, [token, loadDocuments]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphraseInput.trim()) return;
    setIsLoggingIn(true);
    try {
      const valid = await verifyAdminPassphrase(passphraseInput.trim());
      if (valid) {
        sessionStorage.setItem(SESSION_KEY, passphraseInput.trim());
        setToken(passphraseInput.trim());
        setPassphraseInput('');
        setIsAuthenticated(true);
        toast.success('Admin session unlocked.');
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Invalid admin passphrase.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem(SESSION_KEY);
    setToken('');
    setIsAuthenticated(false);
    setDocuments([]);
    setDebugResult(null);
    toast.info('Logged out of Knowledge Admin.');
  };

  const handleFileSelect = (file: File | null) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['pdf', 'docx', 'md', 'markdown', 'txt'].includes(ext)) {
      toast.error('Unsupported format. Please upload PDF, DOCX, MD, or TXT.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File exceeds the 5 MB upload limit.');
      return;
    }
    setSelectedFile(file);
    if (!uploadTitle.trim()) {
      setUploadTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      toast.error('Please select a file first.');
      return;
    }
    setIsUploading(true);
    try {
      const tags = uploadTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const summary = await uploadKnowledgeFile(token, {
        file: selectedFile,
        title: uploadTitle.trim() || selectedFile.name,
        sourceType: uploadSourceType,
        tags,
        replaceSameTitle,
      });

      setLastIngestSummary(summary);
      setSelectedFile(null);
      setUploadTitle('');
      setUploadTags('');
      toast.success(
        summary.deduplicated
          ? 'Identical content already indexed (skipped re-embedding).'
          : `Indexed ${summary.chunksCreated} chunks in ${summary.latencyMs}ms!`,
      );
      await loadDocuments(token);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || noteContent.trim().length < 15) {
      toast.error('Please enter a title and at least 15 characters of content.');
      return;
    }
    setIsSavingNote(true);
    try {
      const tags = noteTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const summary = await ingestKnowledgeNote(token, {
        title: noteTitle.trim(),
        sourceType: noteSourceType,
        content: noteContent.trim(),
        tags,
        replaceSameTitle: true,
      });

      setLastIngestSummary(summary);
      setNoteTitle('');
      setNoteTags('');
      setNoteContent('');
      toast.success(
        `Saved & indexed "${summary.document.title}" (${summary.chunksCreated} chunks).`,
      );
      await loadDocuments(token);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleSeedPortfolio = async () => {
    setIsSyncingPortfolio(true);
    try {
      const summary = await seedPortfolioKnowledge(token);
      toast.success(
        `Synced ${summary.results.length} portfolio documents (${summary.totalChunks} chunks in ${summary.totalLatencyMs}ms).`,
      );
      await loadDocuments(token);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Portfolio sync failed.',
      );
    } finally {
      setIsSyncingPortfolio(false);
    }
  };

  const handleDeleteDoc = async (doc: RagDocumentRecord) => {
    try {
      await deleteKnowledgeDocument(token, doc.id);
      toast.success(`Deleted "${doc.title}" and its vector chunks.`);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleDebugSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (debugQuery.trim().length < 2) return;
    setIsDebugging(true);
    try {
      const res = await debugHybridRetrieval(
        token,
        debugQuery.trim(),
        (debugSourceFilter || null) as SourceType | null,
      );
      setDebugResult(res);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Retrieval debug failed.',
      );
    } finally {
      setIsDebugging(false);
    }
  };

  return (
    <div className="min-h-screen bg-background relative overflow-hidden">
      <div className="bg-gradient-mesh absolute inset-0 pointer-events-none" />

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-8">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border/60 bg-secondary/40 hover:border-primary/50 text-xs font-medium text-foreground transition-colors"
            >
              <ArrowLeft size={14} />
              Back to Portfolio
            </Link>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-gradient">
                RAG Knowledge Admin
              </h1>
              <p className="text-xs text-muted-foreground">
                Manage resume uploads, personal context, vector chunks &amp; hybrid retrieval
              </p>
            </div>
          </div>

          {isAuthenticated && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleSeedPortfolio}
                disabled={isSyncingPortfolio}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                {isSyncingPortfolio ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Sparkles size={14} />
                )}
                Sync Portfolio Data
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border/60 bg-secondary/40 hover:border-destructive/50 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <LogOut size={14} />
                Lock
              </button>
            </div>
          )}
        </header>

        {/* System Readiness Strip */}
        {health && (
          <div className="glass-card p-4 flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold text-foreground/90 mr-1">
              Server Status:
            </span>
            <span
              className={`px-2.5 py-1 rounded-md border ${
                health.supabaseConfigured
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  : 'bg-destructive/10 text-destructive border-destructive/25'
              }`}
            >
              Supabase pgvector: {health.supabaseConfigured ? 'Connected' : 'Missing env'}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md border ${
                health.aiProvider
                  ? 'bg-primary/10 text-primary border-primary/25'
                  : 'bg-destructive/10 text-destructive border-destructive/25'
              }`}
            >
              AI Provider:{' '}
              {health.aiProvider
                ? `${health.aiProvider.toUpperCase()} (${health.chatModel} · ${health.embeddingModel})`
                : 'Missing API key'}
            </span>
            <span className="px-2.5 py-1 rounded-md border bg-secondary/40 text-muted-foreground border-border/50">
              Cohere Reranker: {health.rerankerConfigured ? 'Active' : 'Optional (RRF fallback)'}
            </span>
          </div>
        )}

        {/* Auth Gate */}
        {isCheckingAuth ? (
          <div className="glass-card p-12 flex items-center justify-center gap-3 text-sm text-muted-foreground">
            <Loader2 size={18} className="animate-spin text-primary" />
            <span>Checking admin session...</span>
          </div>
        ) : !isAuthenticated ? (
          <div className="max-w-md mx-auto pt-8">
            <form onSubmit={handleLogin} className="glass-card p-6 sm:p-8 space-y-5">
              <div className="w-12 h-12 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
                <KeyRound size={22} />
              </div>
              <div>
                <h2 className="font-display text-xl font-bold text-foreground">
                  Admin Access Required
                </h2>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Enter your server <code className="text-primary">ADMIN_API_SECRET</code> passphrase to upload documents and inspect the vector store.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-foreground/90 mb-1.5">
                  Admin Passphrase / Token
                </label>
                <input
                  type="password"
                  value={passphraseInput}
                  onChange={(e) => setPassphraseInput(e.target.value)}
                  placeholder="Enter ADMIN_API_SECRET..."
                  required
                  className="w-full px-3.5 py-2.5 rounded-lg bg-secondary/40 border border-border text-sm text-foreground focus:outline-none input-glow"
                />
              </div>
              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full py-2.5 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {isLoggingIn && <Loader2 size={15} className="animate-spin" />}
                Unlock Knowledge Base
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-8">
            {lastIngestSummary && (
              <div className="glass-card p-4 border-emerald-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 text-emerald-400">
                  <CheckCircle2 size={16} />
                  <span>
                    Last ingestion: <strong>{lastIngestSummary.document.title}</strong> —{' '}
                    {lastIngestSummary.chunksCreated} chunks (~{lastIngestSummary.estimatedTokens} tokens) in{' '}
                    {lastIngestSummary.latencyMs}ms
                    {lastIngestSummary.deduplicated && ' (deduplicated via SHA-256)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLastIngestSummary(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Ingestion Grid: Resume Uploader + Personal Details/FAQ Editor */}
            <div className="grid lg:grid-cols-2 gap-6">
              {/* File Dropzone Uploader */}
              <form onSubmit={handleUploadSubmit} className="glass-card p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <Upload size={18} className="text-primary" />
                  <h2 className="font-display text-lg font-bold text-foreground">
                    Upload Resume or Document
                  </h2>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    handleFileSelect(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors cursor-pointer ${
                    isDragging
                      ? 'border-primary bg-primary/10'
                      : 'border-border/60 bg-secondary/20 hover:border-primary/40'
                  }`}
                >
                  <input
                    id="rag-file-upload"
                    type="file"
                    accept=".pdf,.docx,.md,.markdown,.txt"
                    onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                    className="hidden"
                  />
                  <label htmlFor="rag-file-upload" className="cursor-pointer block space-y-2">
                    <FileText size={28} className="mx-auto text-primary/80" />
                    <div className="text-xs sm:text-sm font-medium text-foreground">
                      {selectedFile
                        ? selectedFile.name
                        : 'Drag & drop PDF, DOCX, MD, or TXT (max 5 MB)'}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {selectedFile
                        ? `${(selectedFile.size / 1024).toFixed(1)} KB selected`
                        : 'Structure-aware chunking preserves job roles & project headings'}
                    </p>
                  </label>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-foreground/90 mb-1">
                      Document Title
                    </label>
                    <input
                      type="text"
                      value={uploadTitle}
                      onChange={(e) => setUploadTitle(e.target.value)}
                      placeholder="e.g. Muhammed Ajnas Resume 2026"
                      className="w-full px-3 py-2 rounded-lg bg-secondary/35 border border-border text-xs text-foreground focus:outline-none input-glow"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-foreground/90 mb-1">
                      Source Category
                    </label>
                    <select
                      value={uploadSourceType}
                      onChange={(e) =>
                        setUploadSourceType(e.target.value as SourceType)
                      }
                      className="w-full px-3 py-2 rounded-lg bg-secondary/35 border border-border text-xs text-foreground focus:outline-none input-glow"
                    >
                      {SOURCE_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground/90 mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={uploadTags}
                    onChange={(e) => setUploadTags(e.target.value)}
                    placeholder="e.g. full-stack, react, nestjs, gis, mcp"
                    className="w-full px-3 py-2 rounded-lg bg-secondary/35 border border-border text-xs text-foreground focus:outline-none input-glow"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceSameTitle}
                    onChange={(e) => setReplaceSameTitle(e.target.checked)}
                    className="rounded border-border"
                  />
                  Replace existing document with the same title &amp; category
                </label>

                <button
                  type="submit"
                  disabled={!selectedFile || isUploading}
                  className="w-full py-2.5 px-4 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-medium hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isUploading ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      Parsing, Chunking &amp; Embedding...
                    </>
                  ) : (
                    <>
                      <Upload size={15} />
                      Ingest &amp; Vectorize File
                    </>
                  )}
                </button>
              </form>

              {/* Personal Details & FAQ Editor */}
              <form onSubmit={handleNoteSubmit} className="glass-card p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <PlusCircle size={18} className="text-primary" />
                  <h2 className="font-display text-lg font-bold text-foreground">
                    Add Personal Details / FAQ Note
                  </h2>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-foreground/90 mb-1">
                      Note Title
                    </label>
                    <input
                      type="text"
                      value={noteTitle}
                      onChange={(e) => setNoteTitle(e.target.value)}
                      placeholder="e.g. Availability & Role Preferences"
                      required
                      className="w-full px-3 py-2 rounded-lg bg-secondary/35 border border-border text-xs text-foreground focus:outline-none input-glow"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-foreground/90 mb-1">
                      Category
                    </label>
                    <select
                      value={noteSourceType}
                      onChange={(e) =>
                        setNoteSourceType(e.target.value as SourceType)
                      }
                      className="w-full px-3 py-2 rounded-lg bg-secondary/35 border border-border text-xs text-foreground focus:outline-none input-glow"
                    >
                      {SOURCE_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground/90 mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={noteTags}
                    onChange={(e) => setNoteTags(e.target.value)}
                    placeholder="e.g. availability, notice-period, remote"
                    className="w-full px-3 py-2 rounded-lg bg-secondary/35 border border-border text-xs text-foreground focus:outline-none input-glow"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-foreground/90 mb-1">
                    Content (Markdown supported)
                  </label>
                  <textarea
                    rows={6}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Add extra context not on your resume: preferred roles, relocation/remote readiness, architecture decisions, certifications..."
                    required
                    className="w-full px-3 py-2 rounded-lg bg-secondary/35 border border-border text-xs text-foreground focus:outline-none input-glow resize-y"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSavingNote}
                  className="w-full py-2.5 px-4 rounded-lg border border-primary/50 bg-primary/15 text-primary hover:bg-primary hover:text-primary-foreground transition-colors text-xs sm:text-sm font-medium disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSavingNote ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      Indexing Note...
                    </>
                  ) : (
                    <>
                      <PlusCircle size={15} />
                      Save &amp; Index Note
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Vector Store Inspector Table */}
            <section className="glass-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Database size={18} className="text-primary" />
                  <h2 className="font-display text-lg font-bold text-foreground">
                    Indexed Documents ({documents.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => void loadDocuments(token)}
                  disabled={isLoadingDocs}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border/60 bg-secondary/40 text-xs text-foreground hover:border-primary/40 transition-colors"
                >
                  <RefreshCw
                    size={13}
                    className={isLoadingDocs ? 'animate-spin' : ''}
                  />
                  Refresh
                </button>
              </div>

              {documents.length === 0 ? (
                <div className="p-8 text-center rounded-xl bg-secondary/20 border border-border/40 space-y-3">
                  <p className="text-sm text-muted-foreground">
                    No documents indexed in Supabase yet. Upload your resume above
                    or click <strong>Sync Portfolio Data</strong> to populate
                    the vector database.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border/50 text-muted-foreground">
                        <th className="py-2.5 pr-4 font-medium">Title</th>
                        <th className="py-2.5 px-3 font-medium">Category</th>
                        <th className="py-2.5 px-3 font-medium">Chunks</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium">Updated</th>
                        <th className="py-2.5 pl-3 text-right font-medium">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/30">
                      {documents.map((doc) => (
                        <tr key={doc.id} className="hover:bg-secondary/20">
                          <td className="py-3 pr-4">
                            <div className="font-medium text-foreground">
                              {doc.title}
                            </div>
                            {doc.file_name && (
                              <div className="text-[11px] text-muted-foreground">
                                {doc.file_name}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <span className="px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                              {doc.source_type}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-foreground">
                            {doc.chunk_count}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded ${
                                doc.status === 'ready'
                                  ? 'bg-emerald-500/10 text-emerald-400'
                                  : doc.status === 'failed'
                                    ? 'bg-destructive/15 text-destructive'
                                    : 'bg-amber-500/15 text-amber-300'
                              }`}
                            >
                              {doc.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-muted-foreground">
                            {new Date(doc.updated_at).toLocaleString()}
                          </td>
                          <td className="py-3 pl-3 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDeleteDoc(doc)}
                              title="Delete document and chunks"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-destructive hover:bg-destructive/15 transition-colors"
                            >
                              <Trash2 size={13} />
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Live Retrieval Debugger */}
            <section className="glass-card p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Search size={18} className="text-primary" />
                <div>
                  <h2 className="font-display text-lg font-bold text-foreground">
                    Live Hybrid Retrieval Debugger
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Inspect dense cosine similarity, PostgreSQL FTS rank, RRF fusion, and rerank scores
                  </p>
                </div>
              </div>

              <form onSubmit={handleDebugSearch} className="flex flex-wrap gap-3">
                <input
                  type="text"
                  value={debugQuery}
                  onChange={(e) => setDebugQuery(e.target.value)}
                  placeholder="Test a query (e.g. How did Ajnas achieve 28x GIS speedup?)"
                  className="flex-1 min-w-[240px] px-3.5 py-2.5 rounded-lg bg-secondary/35 border border-border text-xs sm:text-sm text-foreground focus:outline-none input-glow"
                />
                <select
                  value={debugSourceFilter}
                  onChange={(e) => setDebugSourceFilter(e.target.value)}
                  className="px-3 py-2.5 rounded-lg bg-secondary/35 border border-border text-xs text-foreground focus:outline-none input-glow"
                >
                  <option value="">All Categories</option>
                  {SOURCE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={isDebugging || debugQuery.trim().length < 2}
                  className="px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-xs sm:text-sm font-medium hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {isDebugging ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Search size={14} />
                  )}
                  Inspect Retrieval
                </button>
              </form>

              {debugResult && (
                <div className="space-y-4 pt-2">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span>
                      Standalone Query:{' '}
                      <strong className="text-foreground">
                        {debugResult.standaloneQuery}
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      Selected Chunks:{' '}
                      <strong className="text-primary">
                        {debugResult.selectedChunks.length}
                      </strong>{' '}
                      / {debugResult.candidates.length} candidates
                    </span>
                    <span>•</span>
                    <span>
                      Cohere Reranked:{' '}
                      <strong className="text-foreground">
                        {debugResult.reranked ? 'Yes' : 'No (RRF only)'}
                      </strong>
                    </span>
                  </div>

                  {debugResult.candidates.length === 0 ? (
                    <p className="text-xs text-muted-foreground p-4 rounded-lg bg-secondary/20">
                      No matching chunks cleared the similarity or keyword thresholds.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {debugResult.candidates.map((chunk, idx) => (
                        <div
                          key={chunk.id}
                          className="p-4 rounded-xl bg-secondary/30 border border-border/50 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-primary">
                                #{idx + 1}
                              </span>
                              <span className="font-semibold text-foreground">
                                {chunk.metadata?.title}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-primary/10 text-primary">
                                {chunk.section}
                              </span>
                              {chunk.metadata?.company_or_project && (
                                <span className="text-muted-foreground">
                                  ({chunk.metadata.company_or_project})
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                              <span className="px-2 py-0.5 rounded bg-background/60 text-foreground">
                                sim: {chunk.similarity.toFixed(3)}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-background/60 text-foreground">
                                fts: {chunk.ftsRank.toFixed(3)}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-primary/15 text-primary">
                                rrf: {chunk.rrfScore.toFixed(4)}
                              </span>
                              {chunk.rerankScore !== undefined && (
                                <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">
                                  rerank: {chunk.rerankScore.toFixed(3)}
                                </span>
                              )}
                            </div>
                          </div>

                          <pre className="whitespace-pre-wrap font-sans text-xs text-foreground/85 leading-relaxed">
                            {chunk.content}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

export default KnowledgeAdmin;
