import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Mail,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { streamPortfolioChat } from '@/lib/rag/apiClient';
import type { ChatMessage, Citation } from '@/lib/rag/types';

interface UiChatMessage extends ChatMessage {
  id: string;
  citations?: Citation[];
  isStreaming?: boolean;
  isFallback?: boolean;
}

const STARTER_PROMPTS = [
  "Summarize Ajnas's 4 years of experience",
  'How did he achieve the 28× GIS speedup?',
  'Tell me about the MCP Job Portal project',
  'What is his backend & AI tech stack?',
];

const SOURCE_LABELS: Record<string, string> = {
  resume: 'Resume',
  bio: 'Bio',
  project_note: 'Project Note',
  faq: 'FAQ',
  portfolio_sync: 'Portfolio',
};

function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const CitationPills = ({ citations }: { citations: Citation[] }) => {
  const [expanded, setExpanded] = useState(false);

  if (citations.length === 0) return null;

  return (
    <div className="mt-2.5 pt-2 border-t border-border/30">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-primary/90 hover:text-primary transition-colors"
      >
        <Sparkles size={11} />
        <span>Sources ({citations.length})</span>
        {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap gap-1.5 mt-2">
              {citations.map((c, idx) => {
                const sourceLabel = SOURCE_LABELS[c.sourceType] ?? c.sourceType;
                const badgeText = c.companyOrProject
                  ? `${sourceLabel} · ${c.section} (${c.companyOrProject})`
                  : `${sourceLabel} · ${c.section}`;

                return (
                  <span
                    key={`${c.documentId}-${c.section}-${idx}`}
                    title={`${c.title} · relevance ${(c.score * 100).toFixed(0)}%`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-primary/10 text-primary border border-primary/20"
                  >
                    {badgeText}
                  </span>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const PortfolioChatbot = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => textareaRef.current?.focus(), 180);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const stopGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
    );
  };

  const clearChat = () => {
    stopGeneration();
    setMessages([]);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const scrollToContact = () => {
    setIsOpen(false);
    const el = document.getElementById('contact');
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  const sendMessage = async (rawText?: string) => {
    const content = (rawText ?? input).trim();
    if (!content || isStreaming) return;

    const userMsg: UiChatMessage = {
      id: createId(),
      role: 'user',
      content,
    };

    const assistantId = createId();
    const assistantPlaceholder: UiChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      citations: [],
      isStreaming: true,
    };

    const historyForApi: ChatMessage[] = [
      ...messages.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content },
    ];

    setInput('');
    setIsStreaming(true);
    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await streamPortfolioChat(historyForApi, {
        signal: controller.signal,
        onSources: (sources) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, citations: sources } : m,
            ),
          );
        },
        onToken: (token) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: m.content + token } : m,
            ),
          );
        },
        onDone: (fallback) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, isStreaming: false, isFallback: Boolean(fallback) }
                : m,
            ),
          );
        },
        onError: (errMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    isStreaming: false,
                    isFallback: true,
                    content:
                      m.content ||
                      `Unable to retrieve a response right now (${errMsg}). Feel free to reach out via **ajnaskp67@gmail.com** or the Contact section.`,
                  }
                : m,
            ),
          );
        },
      });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const message =
          err instanceof Error
            ? err.message
            : 'Connection error while contacting AI assistant.';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isStreaming: false,
                  isFallback: true,
                  content: `Sorry, I couldn't complete that request (${message}). You can reach Ajnas directly at **ajnaskp67@gmail.com**.`,
                }
              : m,
          ),
        );
      }
    } finally {
      abortControllerRef.current = null;
      setIsStreaming(false);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, isStreaming: false } : m,
        ),
      );
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  return (
    <>
      {/* Floating Launcher Button */}
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.85, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.85, y: 20 }}
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => setIsOpen(true)}
            aria-label="Open Ask AJ AI Portfolio Assistant"
            className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-full glass-card neon-border bg-card/90 text-foreground shadow-[0_0_28px_hsl(var(--primary)/0.3)] hover:shadow-[0_0_36px_hsl(var(--primary)/0.45)] transition-shadow"
          >
            <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 border border-primary/40 text-primary">
              <Bot size={18} />
              <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-background animate-pulse" />
            </span>
            <div className="text-left pr-1">
              <div className="font-display text-xs font-bold tracking-wide text-gradient">
                Ask AJ
              </div>
              <div className="text-[10px] text-muted-foreground leading-tight">
                AI Resume &amp; RAG
              </div>
            </div>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Expandable Glassmorphic Chat Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            role="dialog"
            aria-label="Ask AJ AI Portfolio Assistant"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:right-5 sm:bottom-5 z-50 sm:w-[420px] h-[82vh] sm:h-[600px] max-h-[calc(100vh-2rem)] flex flex-col glass-card border border-primary/30 bg-background/95 backdrop-blur-2xl shadow-[0_20px_70px_rgba(0,0,0,0.65),0_0_40px_hsl(var(--primary)/0.16)] overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-border/50 bg-card/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-primary/15 border border-primary/35 flex items-center justify-center text-primary flex-shrink-0 shadow-[0_0_15px_hsl(var(--primary)/0.25)]">
                  <Bot size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-sm font-bold text-foreground truncate">
                      Ask AJ
                    </h2>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                      Hybrid RAG
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate">
                    Ask about Ajnas&apos;s resume, projects &amp; skills
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={clearChat}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors"
                  >
                    <RotateCcw size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  title="Close assistant (Esc)"
                  aria-label="Close assistant"
                  className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {messages.length === 0 ? (
                <div className="space-y-4 pt-2">
                  <div className="p-4 rounded-xl bg-secondary/35 border border-border/40 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                      <MessageSquare size={14} />
                      <span>Grounded Portfolio Assistant</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Hi! I search Muhammed Ajnas KP&apos;s indexed resume and project
                      knowledge base using hybrid semantic + keyword retrieval. Ask
                      me anything about his experience, architecture work, or tech
                      stack.
                    </p>
                  </div>

                  <div>
                    <p className="text-[11px] uppercase tracking-wider font-semibold text-muted-foreground mb-2">
                      Suggested Questions
                    </p>
                    <div className="grid gap-2">
                      {STARTER_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendMessage(prompt)}
                          className="text-left text-xs px-3 py-2.5 rounded-lg bg-secondary/30 hover:bg-primary/10 border border-border/50 hover:border-primary/40 text-foreground/90 transition-all flex items-center justify-between gap-2 group"
                        >
                          <span>{prompt}</span>
                          <Sparkles
                            size={12}
                            className="text-primary/60 group-hover:text-primary flex-shrink-0"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-primary text-primary-foreground rounded-br-sm'
                          : 'bg-secondary/45 border border-border/50 text-foreground rounded-bl-sm'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      ) : msg.isStreaming && !msg.content ? (
                        <div className="flex items-center gap-1.5 py-1 text-muted-foreground">
                          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" />
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
                            style={{ animationDelay: '0.15s' }}
                          />
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
                            style={{ animationDelay: '0.3s' }}
                          />
                          <span className="ml-1 text-[11px]">
                            Searching knowledge base...
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="prose prose-sm prose-invert max-w-none text-xs sm:text-[13px] prose-p:my-1.5 prose-p:leading-relaxed prose-ul:my-1.5 prose-li:my-0.5 prose-strong:text-foreground prose-code:text-primary prose-code:bg-background/60 prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-code:before:content-none prose-code:after:content-none prose-a:text-primary">
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              components={{
                                a: ({ ...props }) => (
                                  <a
                                    {...props}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  />
                                ),
                              }}
                            >
                              {msg.content}
                            </ReactMarkdown>
                          </div>

                          {msg.citations && msg.citations.length > 0 && (
                            <CitationPills citations={msg.citations} />
                          )}

                          {!msg.isStreaming && (
                            <div className="mt-2 pt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                              <button
                                type="button"
                                onClick={() => void handleCopy(msg.id, msg.content)}
                                className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                              >
                                {copiedId === msg.id ? (
                                  <>
                                    <Check size={11} className="text-emerald-400" />
                                    <span className="text-emerald-400">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={11} />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>

                              {msg.isFallback && (
                                <button
                                  type="button"
                                  onClick={scrollToContact}
                                  className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                                >
                                  <Mail size={11} />
                                  <span>Contact Ajnas</span>
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
              <div ref={scrollEndRef} />
            </div>

            {/* Composer */}
            <div className="p-3 border-t border-border/50 bg-card/60">
              <div className="flex items-end gap-2">
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  rows={1}
                  maxLength={1800}
                  disabled={isStreaming}
                  placeholder="Ask about KINFRA, GIS, MCP, skills..."
                  className="flex-1 resize-none max-h-28 px-3.5 py-2.5 rounded-xl bg-secondary/40 border border-border text-xs sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none input-glow disabled:opacity-60"
                />

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={stopGeneration}
                    title="Stop response"
                    aria-label="Stop response"
                    className="h-10 w-10 rounded-xl bg-destructive/20 border border-destructive/40 text-destructive flex items-center justify-center hover:bg-destructive/30 transition-colors flex-shrink-0"
                  >
                    <Square size={14} className="fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void sendMessage()}
                    disabled={!input.trim()}
                    title="Send message"
                    aria-label="Send message"
                    className="h-10 w-10 rounded-xl bg-primary text-primary-foreground flex items-center justify-center hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity flex-shrink-0"
                  >
                    <Send size={15} />
                  </button>
                )}
              </div>

              <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground px-0.5">
                <span>Grounded answers · Enter to send</span>
                <button
                  type="button"
                  onClick={scrollToContact}
                  className="hover:text-primary transition-colors"
                >
                  Hire / Contact →
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default PortfolioChatbot;
