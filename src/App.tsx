import React, { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { Editor } from '@monaco-editor/react';
import { 
  Folder, FileCode, Sparkles, Send, Plus, Trash2, Code2, 
  PanelLeftClose, PanelLeft, Bot, Puzzle, Wrench, Terminal as TerminalIcon,
  Search, Server, Activity, Plug, StopCircle, Settings, KeyRound, Cpu,
  X, Image as ImageIcon, File, Video, Paperclip
} from 'lucide-react';
import Markdown from 'react-markdown';
import { cn } from './lib/utils';
import { streamCompletion, LLMConfig, ChatMessage, Attachment } from './services/llm';

type WorkspaceFile = {
  id: string;
  name: string;
  language: string;
  content: string;
};

const initialFiles: WorkspaceFile[] = [
  {
    id: 'f1',
    name: 'index.js',
    language: 'javascript',
    content: "console.log('Manus Agent Initialized.');\n\n// Agent capabilities loaded:\n// - Model Context Protocol (MCP)\n// - Terminal Execution\n// - Semantic Code Search\n"
  }
];

type SidebarTab = 'explorer' | 'plan' | 'mcp' | 'skills' | 'settings';

type TaskStatus = 'pending' | 'in-progress' | 'completed' | 'failed';

type AgentTask = {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  subAgent?: string;
};

type TraceLog = {
  id: string;
  timestamp: string;
  phase: 'analysis' | 'planning' | 'execution' | 'verification';
  message: string;
};

const mcpServers = [
  { id: '1', name: 'File System', status: 'connected', type: 'local' },
  { id: '2', name: 'GitHub Integration', status: 'connected', type: 'cloud' },
  { id: '3', name: 'Stripe API', status: 'disconnected', type: 'external' }
];

const availableSkills = [
  { id: 's1', name: 'Web Search', icon: <Search size={14} />, enabled: true },
  { id: 's2', name: 'Terminal / Shell', icon: <TerminalIcon size={14} />, enabled: true },
  { id: 's3', name: 'Workspace Semantic Search', icon: <Code2 size={14} />, enabled: true },
  { id: 's4', name: 'Run E2E Tests', icon: <Activity size={14} />, enabled: false },
];

export default function App() {
  const [files, setFiles] = useState<WorkspaceFile[]>(initialFiles);
  const [activeFileId, setActiveFileId] = useState<string>('f1');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<SidebarTab>('explorer');
  const [terminalOutput, setTerminalOutput] = useState<string>('$ Manus Agent ready in workspace.\n$ Loading Model Context Protocol servers...\n$ MCP Servers loaded. Awaiting instructions.\n');
  
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [logs, setLogs] = useState<TraceLog[]>([]);
  const [agentPhase, setAgentPhase] = useState<'idle' | 'analyzing' | 'planning' | 'executing' | 'verifying'>('idle');
  const [activeSubAgent, setActiveSubAgent] = useState<string | null>(null);
  const [memory, setMemory] = useState<string>('No previous lessons learned in this session.');

  const [messages, setMessages] = useState<(ChatMessage & { id: string })[]>([]);
  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // LLM Config State
  const [llmConfig, setLlmConfig] = useState<LLMConfig>(() => {
    const saved = localStorage.getItem('llmConfig');
    return saved ? JSON.parse(saved) : {
      provider: 'gemini',
      apiKey: process.env.GEMINI_API_KEY || '',
      model: 'gemini-3.1-pro-preview',
      baseUrl: ''
    };
  });

  useEffect(() => {
    localStorage.setItem('llmConfig', JSON.stringify(llmConfig));
  }, [llmConfig]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeFile = files.find(f => f.id === activeFileId);

  // Auto-scroll chat gracefully
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages]);

  const handleCreateFile = () => {
    const name = prompt('File name (e.g., app.ts):', 'newFile.ts');
    if (!name) return;
    const ext = name.split('.').pop() || '';
    const language = getLanguageFromExt(ext);
    const newFile: WorkspaceFile = {
      id: Math.random().toString(36).substring(7),
      name,
      language,
      content: ''
    };
    setFiles([...files, newFile]);
    setActiveFileId(newFile.id);
  };

  const handleUpdateFile = (id: string, newContent: string) => {
    setFiles(prev => prev.map(f => f.id === id ? { ...f, content: newContent } : f));
  };

  const handleDeleteFile = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (files.length <= 1) return alert('Cannot delete the last file.');
    if (!confirm('Are you sure you want to delete this file?')) return;
    const newFiles = files.filter(f => f.id !== id);
    setFiles(newFiles);
    if (activeFileId === id) {
      setActiveFileId(newFiles[0].id);
    }
  };

  const getLanguageFromExt = (ext: string) => {
    const mapping: Record<string, string> = {
      js: 'javascript', ts: 'typescript', jsx: 'javascript', tsx: 'typescript',
      css: 'css', html: 'html', json: 'json', md: 'markdown', py: 'python'
    };
    return mapping[ext] || 'plaintext';
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    Array.from(files).forEach(file => {
      const reader = new FileReader();
      const type = file.type.startsWith('image/') ? 'image' : 
                   file.type.startsWith('video/') ? 'video' : 'document';
      
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        const newAttachment: Attachment = {
          id: Math.random().toString(36).substring(7),
          name: file.name,
          type,
          url: URL.createObjectURL(file), // For local preview
          base64: base64 && base64.includes(',') ? base64.split(',')[1] : '' // Just the raw base64 for LLM
        };

        // If it's a code/text document, we might want to also add it to workspace
        if (type === 'document' && !file.type.includes('pdf')) {
          const textReader = new FileReader();
          textReader.onload = (tEvent) => {
            const content = tEvent.target?.result as string;
            const ext = file.name.split('.').pop() || '';
            setFiles(prev => [...prev, {
              id: Math.random().toString(36).substring(7),
              name: file.name,
              language: getLanguageFromExt(ext),
              content
            }]);
          };
          textReader.readAsText(file);
        }

        setAttachments(prev => [...prev, newAttachment]);
      };
      
      if (type === 'image' || type === 'video') {
         reader.readAsDataURL(file);
      } else {
         reader.readAsText(file);
      }
    });
  };

  const removeAttachment = (id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
  };

  const extractAndApplyEdits = (modelMessage: string, isPartial = false) => {
    try {
      // 1. Parsing Tasks & Plan
      const taskRegex = /<task id="([^"]*)" status="([^"]*)"(?: subagent="([^"]*)")?>([\s\S]*?)(?:<\/task>|$)/g;
      let taskMatch;
      const newTasks: AgentTask[] = [];
      while ((taskMatch = taskRegex.exec(modelMessage)) !== null) {
        if (taskMatch[0].includes('</task>') || !isPartial) {
          newTasks.push({
            id: taskMatch[1] || `task-${Math.random().toString(36).substr(2, 5)}`,
            status: (taskMatch[2] || 'pending') as TaskStatus,
            subAgent: taskMatch[3] || undefined,
            title: (taskMatch[4] || '').split('\n')[0]?.trim() || 'Tarea sin título',
            description: (taskMatch[4] || '').trim()
          });
        }
      }
      if (newTasks.length > 0) {
        setTasks(prev => {
          // Deep compare to avoid unnecessary re-renders
          if (JSON.stringify(prev) === JSON.stringify(newTasks)) return prev;
          return newTasks;
        });
      }

      // 2. Parsing Metadata (Phase, Subagent)
      const phaseMatch = /<phase>([^<]*)(?:<\/phase>|$)/.exec(modelMessage);
      if (phaseMatch && phaseMatch[1]) {
        const phase = phaseMatch[1].trim().toLowerCase() as any;
        setAgentPhase(prev => prev === phase ? prev : phase);
      }

      const subAgentMatch = /<subagent>([^<]*)(?:<\/subagent>|$)/.exec(modelMessage);
      if (subAgentMatch && subAgentMatch[1]) {
        const sub = subAgentMatch[1].trim();
        setActiveSubAgent(prev => prev === sub ? prev : sub);
      }

      const logMatch = /<log phase="([^"]*)">([\s\S]*?)(?:<\/log>|$)/g;
      let lMatch;
      while ((lMatch = logMatch.exec(modelMessage)) !== null) {
        if (lMatch[0].includes('</log>') || !isPartial) {
          const logContent = (lMatch[2] || '').trim();
          if (!logContent) continue;
          
          setLogs(prev => {
            const exists = prev.some(log => log.message === logContent);
            if (exists) return prev;
            return [...prev, {
              id: Math.random().toString(36).substring(7),
              timestamp: new Date().toLocaleTimeString(),
              phase: (lMatch![1] || 'execution') as any,
              message: logContent
            }].slice(-50); // Keep log history manageable
          });
        }
      }

      // 3. Parsing Files (Incremental update ONLY on complete blocks)
      const codeBlockRegex = /```(?:[a-zA-Z0-9\-\+#]+):([a-zA-Z0-9_\-\.\/]+)\n([\s\S]*?)```/g;
      let match;
      let newFiles = [...files];
      let createdOrUpdated = false;

      while ((match = codeBlockRegex.exec(modelMessage)) !== null) {
        const filename = match[1] || 'unknown.txt';
        const content = match[2];
        
        const existingIdx = newFiles.findIndex(f => f.name === filename);
        if (existingIdx !== -1) {
          if (newFiles[existingIdx].content !== content) {
            newFiles[existingIdx] = { ...newFiles[existingIdx], content };
            createdOrUpdated = true;
          }
        } else {
          newFiles.push({
            id: Math.random().toString(36).substring(7),
            name: filename,
            language: getLanguageFromExt(filename.split('.').pop() || ''),
            content
          });
          createdOrUpdated = true;
        }
      }

      if (createdOrUpdated) {
        setFiles(newFiles);
      }
      
      // Simulate terminal commands if found in a complete text block
      if (!isPartial && (modelMessage.includes('npm install') || modelMessage.includes('npm run'))) {
         setTerminalOutput(prev => prev + `\n[Agent Shell] Running: ${modelMessage.match(/npm [^`\n]+/)?.[0] || 'background process'}...`);
         setTimeout(() => setTerminalOutput(prev => prev + '\n[Agent Shell] Command executed successfully.'), 1500);
      }
    } catch (error) {
      console.error("Error parsing agent output:", error);
    }
  };

  const stopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsGenerating(false);
    }
  };

  const sendMessage = async () => {
    if (!input.trim() || isGenerating) return;
    
    // Check key depending on provider
    if (!llmConfig.apiKey && llmConfig.provider !== 'custom') {
      alert('API Key is missing. Please configure it in the Settings Tab.');
      setActiveTab('settings');
      setSidebarOpen(true);
      return;
    }

    const userMessage = { id: Math.random().toString(), role: 'user' as const, content: input };
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsGenerating(true);

    const modelMessageId = Math.random().toString();
    setMessages(prev => [...prev, { id: modelMessageId, role: 'assistant' as const, content: '' }]);

    abortControllerRef.current = new AbortController();

    try {
      const workspaceContext = files.map(f => `--- File: ${f.name} ---\n${f.content}\n`).join('\n');
      const systemInstruction = `Eres un agente de codificación AI profesional y autónomo. Operas dentro de un entorno de Model Context Protocol (MCP).
DEBES seguir un flujo de trabajo profesional autónomo: ANALIZAR -> PLANIFICAR -> EJECUTAR -> VERIFICAR.

IMPORTANTE: DEBES RESPONDER SIEMPRE EN ESPAÑOL.

CAPACIDADES PRINCIPALES:
- Web Search (Skill)
- Terminal Execution (Skill)
- Semantic Workspace Search (Meta)
- Memory: Long-term persistence in this session.

ETIQUETAS DE FLUJO DE TRABAJO (OBLIGATORIAS EN CADA RESPUESTA):
1. <phase>[analyzing|planning|executing|verifying]</phase>: Declara la fase actual.
2. <subagent>[nombre]</subagent>: Declara la persona (ej. "Arquitecto", "Desarrollador", "Tester").
3. <task id="ID" status="[pending|in-progress|completed|failed]" [subagent="nombre"]>Encabezado del Item\nDescripción detallada</task>: Crea o ACTUALIZA la lista completa de tareas en cada respuesta relevante.
4. <log phase="PHASE">Actualización contextual para el registro de ejecución</log>.
5. <thinking>Tu monólogo interno, razonamiento y desglose paso a paso. Esta etiqueta es obligatoria en cada turno.</thinking>

DOCUMENTACIÓN Y TRAZABILIDAD:
- Muestra siempre el contexto completo de planificación en tus etiquetas. 
- DEBES mantener el estado. Si mencionas sub-agentes especializados, actúa como ellos.

OPERACIONES DE CÓDIGO:
Los archivos modificados o creados DEBEN usar el formato de bloque de código específico (sin espacios alrededor de los dos puntos):
\`\`\`language:filename.ext
// Contenido completo
\`\`\`

GESTIÓN DE TOKENS:
Sé eficiente pero minucioso con la lista de tareas y las etiquetas de metadatos.`;

      // Build chat history for LLM adapter
      const systemMessage: ChatMessage = { role: 'system', content: systemInstruction };
      const chatHistoryForAdapter: ChatMessage[] = messages.slice(-10).map(m => ({
         role: m.role === 'assistant' ? 'assistant' : 'user',
         content: m.content
      }));
      chatHistoryForAdapter.push({ role: 'user', content: userMessage.content });

      const messagesPayload = [systemMessage, ...chatHistoryForAdapter];

      const stream = streamCompletion(messagesPayload, llmConfig, abortControllerRef.current.signal, attachments);

      let fullResponse = '';
      for await (const chunk of stream) {
        fullResponse += chunk;
        setMessages(prev => {
          const newMessages = [...prev];
          const lastIdx = newMessages.length - 1;
          if (newMessages[lastIdx].id === modelMessageId) {
            newMessages[lastIdx] = { ...newMessages[lastIdx], content: fullResponse };
          }
          return newMessages;
        });

        // Parse meta-tags incrementally to update Plan/Logs while streaming
        extractAndApplyEdits(fullResponse, true);
      }

      // Final pass on full message
      extractAndApplyEdits(fullResponse, false);
      setAttachments([]);

      // Memory Extraction (Autonomous Learning)
      const learnedMatch = /<memory>([\s\S]*?)<\/memory>/.exec(fullResponse);
      if (learnedMatch && learnedMatch[1]) {
         setMemory(prev => prev + '\n- ' + learnedMatch[1].trim());
      } else {
         // Auto-summarize if no explicit memory tag
         setMemory(prev => prev.length > 500 ? prev.slice(-500) : prev + `\n- Accomplished: ${input.slice(0, 50)}...`);
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setTerminalOutput(prev => prev + '\n[Agent] Generation stopped by user.\n');
      } else {
        console.error(err);
        setMessages(prev => prev.map(m => m.id === modelMessageId ? { ...m, content: `Error: ${err.message || 'Failed to fetch AI response.'}` } : m));
      }
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="flex flex-col md:flex-row h-[100dvh] w-full bg-[#0f111a] text-slate-300 font-sans overflow-hidden">
      
      {/* Sidebar Navigation */}
      <div className="hidden md:flex w-14 bg-[#141620] border-r border-[#1e2130] flex-col items-center py-4 shrink-0 gap-4">
        <button 
          onClick={() => setActiveTab('explorer')}
          className={cn("p-2 rounded-lg transition-colors", activeTab === 'explorer' ? "bg-[#3b82f6] text-white" : "text-slate-500 hover:text-slate-300")}
          title="Explorer"
        >
          <Folder size={20} />
        </button>
        <button 
          onClick={() => setActiveTab('plan')}
          className={cn("p-2 rounded-lg transition-colors", activeTab === 'plan' ? "bg-[#f59e0b] text-white" : "text-slate-500 hover:text-slate-300")}
          title="Execution Plan"
        >
          <Activity size={20} />
        </button>
        <button 
          onClick={() => setActiveTab('mcp')}
          className={cn("p-2 rounded-lg transition-colors", activeTab === 'mcp' ? "bg-[#8b5cf6] text-white" : "text-slate-500 hover:text-slate-300")}
          title="MCP Servers"
        >
          <Server size={20} />
        </button>
        <button 
          onClick={() => setActiveTab('skills')}
          className={cn("p-2 rounded-lg transition-colors", activeTab === 'skills' ? "bg-[#10b981] text-white" : "text-slate-500 hover:text-slate-300")}
          title="Agent Skills"
        >
          <Wrench size={20} />
        </button>
        <div className="flex-1" />
        <button 
          onClick={() => setActiveTab('settings')}
          className={cn("p-2 rounded-lg transition-colors", activeTab === 'settings' ? "bg-[#3b82f6] text-white" : "text-slate-500 hover:text-slate-300")}
          title="Settings"
        >
          <Settings size={20} />
        </button>
      </div>

      {/* Sidebar Panel */}
      {sidebarOpen && (
        <div className="absolute inset-y-0 left-0 z-50 md:relative h-full w-64 bg-[#1a1d27] md:border-r border-slate-800 flex flex-col shrink-0 shadow-2xl md:shadow-none">
          
          {/* Mobile Tabs */}
          <div className="flex md:hidden border-b border-slate-800 p-2 gap-2 shrink-0 flex-wrap">
             <button onClick={() => setActiveTab('explorer')} className={cn("p-1.5 rounded flex-1 text-[11px] font-bold text-center", activeTab === 'explorer' ? "bg-[#3b82f6] text-white" : "bg-slate-800 text-slate-400")}>FILES</button>
             <button onClick={() => setActiveTab('plan')} className={cn("p-1.5 rounded flex-1 text-[11px] font-bold text-center", activeTab === 'plan' ? "bg-[#f59e0b] text-white" : "bg-slate-800 text-slate-400")}>PLAN</button>
             <button onClick={() => setActiveTab('mcp')} className={cn("p-1.5 rounded flex-1 text-[11px] font-bold text-center", activeTab === 'mcp' ? "bg-[#8b5cf6] text-white" : "bg-slate-800 text-slate-400")}>MCP</button>
             <button onClick={() => setActiveTab('skills')} className={cn("p-1.5 rounded flex-1 text-[11px] font-bold text-center", activeTab === 'skills' ? "bg-[#10b981] text-white" : "bg-slate-800 text-slate-400")}>SKILLS</button>
             <button onClick={() => setActiveTab('settings')} className={cn("p-1.5 rounded flex-1 text-[11px] font-bold text-center", activeTab === 'settings' ? "bg-[#3b82f6] text-white" : "bg-slate-800 text-slate-400")}><Settings size={14} className="mx-auto"/></button>
             <button onClick={() => setSidebarOpen(false)} className="p-1.5 ml-1 text-slate-400 hover:text-white bg-slate-800/50 rounded"><PanelLeftClose size={14}/></button>
          </div>

          {activeTab === 'explorer' && (
            <>
              <div className="flex items-center justify-between p-4 border-b border-slate-800 hidden md:flex">
                <h2 className="text-xs font-bold text-slate-400 tracking-wider">WORKSPACE FILES</h2>
                <button onClick={handleCreateFile} className="p-1 hover:bg-slate-700 rounded text-slate-400 hover:text-white transition-colors" title="New File">
                  <Plus size={14} />
                </button>
              </div>
              <div className="flex md:hidden items-center justify-between px-4 py-2 border-b border-slate-800 bg-[#141620]">
                <h2 className="text-xs font-bold text-slate-400 tracking-wider">WORKSPACE</h2>
                <button onClick={handleCreateFile} className="p-1 bg-[#3b82f6] rounded text-white transition-colors flex items-center gap-1 text-[10px] px-2">
                  <Plus size={10} /> NEW
                </button>
              </div>
              <div className="overflow-y-auto flex-1 py-2">
                {files.map(f => (
                  <div 
                    key={f.id} 
                    onClick={() => { setActiveFileId(f.id); if(window.innerWidth < 768) setSidebarOpen(false); }}
                    className={cn(
                      "flex items-center justify-between px-4 py-3 md:py-1.5 cursor-pointer text-[13px] group transition-colors",
                      activeFileId === f.id ? "bg-[#3b82f6] text-white" : "hover:bg-[#252837] text-slate-400"
                    )}
                  >
                    <div className="flex items-center gap-2 overflow-hidden">
                      <FileCode size={14} className="shrink-0" />
                      <span className="truncate">{f.name}</span>
                    </div>
                    {files.length > 1 && (
                      <button 
                        onClick={(e) => handleDeleteFile(f.id, e)}
                        className="opacity-0 group-hover:opacity-100 hover:text-red-400 p-0.5 md:opacity-0 opacity-100"
                      >
                         <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {activeTab === 'plan' && (
            <>
              <div className="flex items-center justify-between p-4 border-b border-slate-800">
                <h2 className="text-xs font-bold text-slate-400 tracking-wider flex items-center gap-2 uppercase">
                   <Activity size={14} className="text-amber-500" /> Autonomous Plan
                </h2>
                <div className={cn(
                  "px-2 py-0.5 rounded text-[9px] font-bold uppercase",
                  agentPhase === 'idle' ? "bg-slate-800 text-slate-500" : "bg-amber-500/20 text-amber-500 animate-pulse"
                )}>
                  {agentPhase}
                </div>
              </div>
              <div className="overflow-y-auto flex-1 py-4 px-3 flex flex-col gap-4">
                {tasks.length === 0 ? (
                  <div className="text-center py-10 px-4">
                    <Sparkles size={32} className="mx-auto mb-3 text-slate-700" />
                    <p className="text-xs text-slate-500">Submit a request to generate an autonomous execution plan.</p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {tasks.map(task => (
                      <div key={task.id} className={cn(
                        "p-3 rounded-lg border flex flex-col gap-1 transition-all",
                        task.status === 'completed' ? "bg-green-500/5 border-green-500/30" : 
                        task.status === 'in-progress' ? "bg-blue-500/5 border-blue-500/40 shadow-blue-500/10 shadow-sm" :
                        "bg-[#252837] border-slate-700/50"
                      )}>
                        <div className="flex items-center justify-between">
                          <span className={cn(
                            "text-[10px] font-bold uppercase px-1.5 py-0.5 rounded",
                            task.status === 'completed' ? "bg-green-500/20 text-green-400" :
                            task.status === 'in-progress' ? "bg-blue-500/20 text-blue-400" :
                            "bg-slate-700 text-slate-400"
                          )}>
                            {task.status}
                          </span>
                          {task.subAgent && <span className="text-[9px] text-slate-500 flex items-center gap-1 bg-slate-800/80 px-1.5 rounded"><Bot size={10}/> {task.subAgent}</span>}
                        </div>
                        <h4 className={cn("text-[13px] font-medium mt-1", task.status === 'completed' ? "text-slate-400 line-through" : "text-slate-200")}>{task.title}</h4>
                        <p className="text-[11px] text-slate-500 leading-relaxed">{task.description.split('\n').slice(1).join(' ')}</p>
                      </div>
                    ))}
                  </div>
                )}

                {logs.length > 0 && (
                  <div className="mt-4 border-t border-slate-800 pt-4">
                     <h3 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-3 flex items-center gap-2">
                        <TerminalIcon size={12} /> Execution Logs
                     </h3>
                     <div className="space-y-2">
                        {logs.slice(-5).map(log => (
                          <div key={log.id} className="text-[10px] grid grid-cols-[60px_1fr] gap-2 font-mono">
                            <span className="text-slate-600">[{log.timestamp}]</span>
                            <div className="flex gap-1 overflow-hidden">
                              <span className="text-blue-500 uppercase shrink-0">[{log.phase}]</span>
                              <span className="text-slate-400 truncate">{log.message}</span>
                            </div>
                          </div>
                        ))}
                     </div>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'mcp' && (
            <>
              <div className="flex items-center justify-between p-4 border-b border-slate-800">
                <h2 className="text-xs font-bold text-slate-400 tracking-wider">MCP SERVERS</h2>
                <button className="p-1 hover:bg-slate-700 rounded text-slate-400 transition-colors" title="Connect Protocol">
                  <Plug size={14} />
                </button>
              </div>
              <div className="overflow-y-auto flex-1 py-2 px-2 flex flex-col gap-2">
                {mcpServers.map(server => (
                   <div key={server.id} className="p-3 bg-[#252837] rounded-lg border border-slate-700/50">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[13px] font-medium text-slate-200">{server.name}</span>
                        <div className={cn("w-2 h-2 rounded-full", server.status === 'connected' ? "bg-green-500" : "bg-red-500")} />
                      </div>
                      <p className="text-[11px] text-slate-500 capitalize">{server.type} Protocol</p>
                   </div>
                ))}
              </div>
            </>
          )}

          {activeTab === 'skills' && (
            <>
              <div className="flex items-center justify-between p-4 border-b border-slate-800">
                <h2 className="text-xs font-bold text-slate-400 tracking-wider">AGENT SKILLS</h2>
              </div>
              <div className="overflow-y-auto flex-1 py-2 px-2 flex flex-col gap-2">
                {availableSkills.map(skill => (
                   <div key={skill.id} className="flex items-center justify-between p-3 bg-[#252837] rounded-lg border border-slate-700/50 opacity-90">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded bg-slate-800 text-slate-300">{skill.icon}</div>
                        <span className="text-[13px] text-slate-300">{skill.name}</span>
                      </div>
                      <input type="checkbox" checked={skill.enabled} readOnly className="accent-blue-500" />
                   </div>
                ))}
              </div>
            </>
          )}

          {activeTab === 'settings' && (
            <>
              <div className="flex items-center justify-between p-4 border-b border-slate-800">
                <h2 className="text-xs font-bold text-slate-400 tracking-wider flex items-center gap-2">
                  <Cpu size={14} /> AI CONFIGURATION
                </h2>
              </div>
              <div className="overflow-y-auto flex-1 py-4 px-3 flex flex-col gap-4 text-sm text-slate-300">
                <p className="text-[11px] text-slate-400 mb-2 leading-relaxed">
                  Configure the model for this Autonomous Agent. Supports direct APIs or OpenAI-compatible endpoints like OpenRouter.
                </p>
                
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Provider</label>
                  <select 
                    value={llmConfig.provider} 
                    onChange={e => setLlmConfig({...llmConfig, provider: e.target.value as LLMConfig['provider']})}
                    className="w-full bg-[#0f111a] border border-slate-700/50 rounded-md p-2 text-[13px] outline-none focus:border-blue-500"
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI</option>
                    <option value="openrouter">OpenRouter (Any Model)</option>
                    <option value="custom">Custom Endpoint</option>
                  </select>
                </div>

                {['custom', 'openrouter', 'openai'].includes(llmConfig.provider) && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Base URL</label>
                    <input 
                      type="text" 
                      value={llmConfig.baseUrl || ''} 
                      onChange={e => setLlmConfig({...llmConfig, baseUrl: e.target.value})}
                      placeholder={llmConfig.provider === 'openrouter' ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://...'}
                      className="w-full bg-[#0f111a] border border-slate-700/50 rounded-md p-2 text-[13px] outline-none focus:border-blue-500 font-mono text-[11px]"
                    />
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex justify-between">
                    <span>Model Name</span>
                    {llmConfig.provider === 'openrouter' && <a href="https://openrouter.ai/docs" target="_blank" className="text-blue-400 hover:underline">Models</a>}
                  </label>
                  <input 
                    type="text" 
                    value={llmConfig.model} 
                    onChange={e => setLlmConfig({...llmConfig, model: e.target.value})}
                    placeholder="e.g., anthropic/claude-3.5-sonnet"
                    className="w-full bg-[#0f111a] border border-slate-700/50 rounded-md p-2 text-[13px] outline-none focus:border-blue-500 font-mono text-[12px]"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                    <KeyRound size={12} /> API Key
                  </label>
                  <input 
                    type="password" 
                    value={llmConfig.apiKey} 
                    onChange={e => setLlmConfig({...llmConfig, apiKey: e.target.value})}
                    placeholder="sk-..."
                    className="w-full bg-[#0f111a] border border-slate-700/50 rounded-md p-2 text-[13px] outline-none focus:border-blue-500 font-mono text-[12px]"
                  />
                </div>
                
                <div className="flex flex-col gap-1.5">
                  <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Custom System Instructions</label>
                  <textarea 
                    value={llmConfig.customInstructions || ''} 
                    onChange={e => setLlmConfig({...llmConfig, customInstructions: e.target.value})}
                    placeholder="Specific instructions for your agent..."
                    className="w-full bg-[#0f111a] border border-slate-700/50 rounded-md p-2 text-[13px] outline-none focus:border-blue-500 h-24 resize-none"
                  />
                  <p className="text-[10px] text-slate-500">Append specific rules or personal context to the agent's prompt.</p>
                </div>
                
                <div className="mt-4 p-3 bg-blue-900/10 border border-blue-900/30 rounded-lg text-[11px] text-blue-300/80 leading-relaxed text-center">
                  Model configuration is saved locally in your browser.
                </div>
              </div>
            </>
          )}

        </div>
      )}

      {/* Main Editor Area */}
      <div className="flex-[2] md:flex-1 flex flex-col min-w-0 border-b md:border-b-0 border-slate-800">
        <div className="h-12 bg-[#1a1d27] border-b border-slate-800 flex items-center px-4 gap-4 shrink-0">
          <button 
            onClick={() => setSidebarOpen(!sidebarOpen)} 
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded transition-colors"
          >
             <PanelLeft size={18} />
          </button>
          
          <div className="flex items-center gap-2 px-3 py-1 bg-[#0f111a] rounded-t-md border-b-2 border-[#3b82f6] text-sm text-slate-200 max-w-[200px] md:max-w-none">
            <FileCode size={14} className="text-[#3b82f6] shrink-0" />
            <span className="truncate">{activeFile?.name || 'No file selected'}</span>
          </div>
        </div>
        
        <div className="flex-1 bg-[#141620] relative flex flex-col min-h-[150px]">
          {activeFile ? (
            <div className="flex-1 overflow-hidden relative">
              <Editor
                height="100%"
                path={activeFile.name}
                language={activeFile.language}
                theme="vs-dark"
                value={activeFile.content}
                onChange={(value) => handleUpdateFile(activeFile.id, value || '')}
                options={{
                  minimap: { enabled: false },
                  fontSize: 14,
                  fontFamily: 'JetBrains Mono, monospace',
                  padding: { top: 16 },
                  scrollBeyondLastLine: false,
                  lineHeight: 24,
                  roundedSelection: false,
                  suggest: { showWords: false }
                }}
              />
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-slate-500 flex-col gap-4 text-center p-4">
              <Code2 size={48} className="opacity-20" />
              <p className="text-sm">Select or create a file to start editing</p>
            </div>
          )}

          {/* Local Simulated Terminal */}
          <div className="h-32 md:h-48 bg-[#0f111a] border-t border-slate-800 shrink-0 flex flex-col">
            <div className="flex items-center px-4 py-1 border-b border-slate-800 bg-[#141620]">
              <span className="text-[10px] md:text-xs font-mono text-slate-400 flex items-center gap-2">
                <TerminalIcon size={12} /> TERMINAL
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] md:text-[13px] text-green-400 bg-black/40">
              <pre className="whitespace-pre-wrap">{terminalOutput}</pre>
            </div>
          </div>
        </div>
      </div>

      {/* AI Agent Panel */}
      <div className="w-full md:w-96 flex-[3] md:flex-none bg-[#1a1d27] md:border-l border-slate-800 flex flex-col shrink-0 shadow-2xl relative z-10 min-h-[300px]">
        <div className="h-12 border-b border-slate-800 flex items-center px-4 shrink-0 gap-2 text-slate-200 font-medium bg-[#141620] md:bg-transparent">
          <div className="w-6 h-6 rounded bg-blue-600/20 text-blue-400 flex items-center justify-center relative">
            <Sparkles size={14} />
            {isGenerating && <span className="absolute -top-1 -right-1 w-2 h-2 bg-blue-500 rounded-full animate-ping" />}
          </div>
          <span className="truncate">Manus Agent</span>
          {activeSubAgent && (
             <span className="text-[9px] bg-[#3b82f6]/20 text-[#3b82f6] px-1.5 py-0.5 rounded border border-[#3b82f6]/30 font-bold uppercase tracking-tighter">
               {activeSubAgent}
             </span>
          )}
          <span className="ml-auto text-[9px] md:text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-blue-900/30 text-blue-400 border border-blue-800/50 truncate">MCP Active</span>
        </div>
        
        <div className="flex-1 overflow-y-auto p-3 md:p-4 flex flex-col gap-4 bg-[#1a1d27]">
          {messages.length === 0 && (
            <div className="text-center text-slate-500 mt-6 md:mt-10 flex flex-col items-center">
              <div className="w-12 h-12 md:w-16 md:h-16 bg-slate-800/50 rounded-2xl flex items-center justify-center mb-3 md:mb-4 border border-slate-700 shadow-inner">
                <Puzzle size={24} className="text-[#8b5cf6]" />
              </div>
              <h3 className="text-slate-300 font-medium mb-1 text-sm md:text-base">Autonomous MCP Agent</h3>
              <p className="text-[11px] md:text-xs max-w-[250px] leading-relaxed">
                Powered by tools, skills, and Model Context Protocol. Provide an instruction and I will execute tasks, edit files, and run commands.
              </p>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={cn(
              "flex flex-col gap-1 w-full",
              m.role === 'user' ? "items-end" : "items-start"
            )}>
              <span className="text-[10px] text-slate-500 uppercase font-semibold tracking-wider flex items-center gap-1 px-1">
                {m.role === 'user' ? 'You' : <><Bot size={10} className="text-blue-400"/> Manus</>}
              </span>
              <div className={cn(
                "p-2.5 md:p-3 rounded-lg text-[12px] md:text-[13px] markdown-body overflow-hidden shadow-sm",
                m.role === 'user' 
                  ? "bg-[#3b82f6] text-white rounded-tr-sm max-w-[90%]" 
                  : "bg-[#252837] text-slate-200 rounded-tl-sm w-full border border-slate-800/50"
              )}>
                {m.role === 'user' ? (
                  <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {/* Thinking Section */}
                    {m.role === 'assistant' && m.content.includes('<thinking>') && (
                      <div className="bg-[#0f111a] border border-slate-700/50 rounded-md p-2.5 mb-2">
                        <div className="flex items-center gap-2 text-[10px] text-blue-400 font-bold uppercase mb-1.5 tracking-widest border-b border-slate-800 pb-1">
                          <Bot size={12} /> Razonamiento Autónomo
                        </div>
                        <div className="text-[11px] text-slate-400 italic leading-relaxed">
                          {(() => {
                            try {
                              const match = m.content.match(/<thinking>([\s\S]*?)(?:<\/thinking>|$)/);
                              return match?.[1]?.trim() || "Formulando plan...";
                            } catch (e) {
                              return "Procesando...";
                            }
                          })()}
                        </div>
                      </div>
                    )}
                    
                    <Markdown
                      components={{
                        code({node, inline, className, children, ...props}: any) {
                          const rawLangMatch = /language-(.+)/.exec(className || '');
                          
                          if (!inline) {
                            const langString = (rawLangMatch && rawLangMatch[1]) ? rawLangMatch[1] : '';
                            const isSpecial = langString.includes(':');
                            const displayFilename = isSpecial ? (langString.split(':')[1] || '') : '';
                            
                            // Hide metadata tags from markdown output to keep chat clean
                            if (displayFilename.match(/^(phase|subagent|task|log|thinking|memory)$/)) return null;

                            return (
                              <div className="my-2 md:my-3 rounded-md overflow-hidden bg-[#0f111a] border border-slate-700/50 shadow-inner">
                                {isSpecial && (
                                  <div className="bg-[#141620] px-2 md:px-3 py-1 md:py-1.5 text-[10px] md:text-xs text-slate-400 border-b border-slate-700/50 flex items-center gap-2 font-mono">
                                    <FileCode size={10} className="text-blue-400" /> {displayFilename}
                                  </div>
                                )}
                                <pre className="p-2 md:p-3 overflow-x-auto text-[11px] md:text-[12px] leading-relaxed">
                                  <code className={className} {...props}>
                                    {children}
                                  </code>
                                </pre>
                              </div>
                            );
                          }
                          return (
                            <code className="bg-black/30 px-1 py-0.5 rounded text-blue-300 font-mono text-[10px] md:text-[11px]" {...props}>
                              {children}
                            </code>
                          );
                        }
                      }}
                    >
                      {m.content}
                    </Markdown>
                  </div>
                )}
              </div>
            </div>
          ))}
          {isGenerating && (
             <div className="flex items-center gap-2 text-slate-500 text-[10px] md:text-xs mt-1 self-start bg-slate-800/30 px-3 py-1.5 rounded-full">
               <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-ping" />
               Agent is thinking...
             </div>
          )}
          <div ref={messagesEndRef} className="h-1" />
        </div>

        <div className="p-3 md:p-4 bg-[#1a1d27] border-t border-slate-800 shrink-0 relative">
          
          {/* Attachments Preview */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {attachments.map(att => (
                <div key={att.id} className="relative group bg-[#0f111a] border border-slate-700 p-1.5 pr-8 rounded-lg flex items-center gap-2 max-w-[150px]">
                  {att.type === 'image' && <ImageIcon size={14} className="text-blue-400" />}
                  {att.type === 'video' && <Video size={14} className="text-purple-400" />}
                  {att.type === 'document' && <File size={14} className="text-green-400" />}
                  <span className="text-[10px] truncate text-slate-400">{att.name}</span>
                  <button 
                    onClick={() => removeAttachment(att.id)}
                    className="absolute right-1 top-1 text-slate-500 hover:text-red-400 p-0.5"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="relative flex flex-col bg-[#0f111a] border border-slate-700/80 focus-within:border-[#3b82f6] rounded-xl transition-colors shadow-inner overflow-hidden">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask Manus to build, debug..."
              className="w-full bg-transparent p-2.5 md:p-3 pb-8 md:pb-8 text-[13px] md:text-sm text-slate-200 resize-none outline-none min-h-[70px] md:min-h-[80px]"
            />
            
            <input 
              type="file" 
              multiple 
              className="hidden" 
              ref={fileInputRef} 
              onChange={handleFileUpload}
              accept="image/*,video/*,.pdf,.txt,.md,.py,.js,.ts,.tsx,.jsx,.html,.css,.json"
            />

            <div className="absolute bottom-2 left-2 md:left-3 flex gap-2">
               <button 
                onClick={() => fileInputRef.current?.click()}
                className="text-slate-500 hover:text-blue-400 transition-colors tooltip relative group p-1" 
                title="Attach file to Context"
               >
                  <Paperclip size={14} className="md:w-4 md:h-4" />
               </button>
               <button className="text-slate-500 hover:text-green-400 transition-colors tooltip relative group p-1" title="Invoke MCP Server">
                  <Server size={14} className="md:w-4 md:h-4" />
               </button>
            </div>

            <div className="absolute bottom-2 right-2 flex items-center gap-1 md:gap-2">
              {isGenerating ? (
                <button 
                  onClick={stopGeneration}
                  className="p-1 md:p-1.5 bg-red-500/20 text-red-400 rounded-lg hover:bg-red-500/30 transition-colors"
                  title="Stop generating"
                >
                  <StopCircle size={14} className="md:w-4 md:h-4" />
                </button>
              ) : (
                <button 
                  onClick={sendMessage}
                  disabled={!input.trim()}
                  className="p-1 md:p-1.5 bg-[#3b82f6] text-white rounded-lg hover:bg-blue-600 disabled:opacity-50 disabled:hover:bg-[#3b82f6] transition-colors shadow-sm"
                >
                  <Send size={14} className="md:w-4 md:h-4" />
                </button>
              )}
            </div>
          </div>
          <div className="hidden md:flex text-[10px] text-slate-500 mt-2 justify-center gap-4">
            <span><strong>⇧ + ↵</strong> New line</span>
            <span><strong>↵</strong> Send</span>
          </div>
        </div>
      </div>
    </div>
  );
}


