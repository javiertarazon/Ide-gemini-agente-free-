import React, { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { Editor } from '@monaco-editor/react';
import { 
  Folder, FileCode, Sparkles, Send, Plus, Trash2, Code2, 
  PanelLeftClose, PanelLeft, Bot, Puzzle, Wrench, Terminal as TerminalIcon,
  Search, Server, Activity, Plug, StopCircle
} from 'lucide-react';
import { GoogleGenAI } from '@google/genai';
import Markdown from 'react-markdown';
import { cn } from './lib/utils';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

type WorkspaceFile = {
  id: string;
  name: string;
  language: string;
  content: string;
};

type ChatMessage = {
  id: string;
  role: 'user' | 'model';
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

type SidebarTab = 'explorer' | 'mcp' | 'skills';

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
  
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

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

  const extractAndApplyEdits = (modelMessage: string) => {
    const codeBlockRegex = /```(?:[a-zA-Z0-9\-\+#]+):([a-zA-Z0-9_\-\.\/]+)\n([\s\S]*?)```/g;
    let match;
    let newFiles = [...files];
    let createdOrUpdated = false;

    // Simulate agent using terminal
    if (modelMessage.includes('npm install') || modelMessage.includes('npm run') || modelMessage.includes('python')) {
       setTerminalOutput(prev => prev + '\n$ Auto-executing commanded process...\n$ Done.\n');
    }

    while ((match = codeBlockRegex.exec(modelMessage)) !== null) {
      const filename = match[1];
      const content = match[2];
      
      const existingIdx = newFiles.findIndex(f => f.name === filename);
      if (existingIdx !== -1) {
        newFiles[existingIdx] = { ...newFiles[existingIdx], content };
        createdOrUpdated = true;
      } else {
        const ext = filename.split('.').pop() || '';
        newFiles.push({
          id: Math.random().toString(36).substring(7),
          name: filename,
          language: getLanguageFromExt(ext),
          content
        });
        createdOrUpdated = true;
      }
    }

    if (createdOrUpdated) {
      setFiles(newFiles);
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
    if (!process.env.GEMINI_API_KEY) {
      alert('GEMINI_API_KEY is not defined in the environment.');
      return;
    }

    const userMessage: ChatMessage = { id: Math.random().toString(), role: 'user', content: input };
    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsGenerating(true);

    const modelMessageId = Math.random().toString();
    setMessages(prev => [...prev, { id: modelMessageId, role: 'model', content: '' }]);

    abortControllerRef.current = new AbortController();

    try {
      const workspaceContext = files.map(f => `--- File: ${f.name} ---\n${f.content}\n`).join('\n');
      const systemInstruction = `You are a Manus-scale autonomous AI coding agent integrated directly into the user's IDE via the Model Context Protocol (MCP).
You have access to advanced capabilities including Web Search, semantic code querying, and terminal execution, represented by your MCP integrations.
CURRENT WORKSPACE FILES:
${workspaceContext}

CRITICAL: When you want to modify a file or create a NEW file, you MUST output your code inside a special codeblock where the language tag includes a colon and the filename.
Format exactly like this (no spaces around the colon):
\`\`\`javascript:filename.js
// complete new code here
\`\`\`
If you output this format, the IDE will automatically parse it and overwrite/create the document. 
ALWAYS return the full complete file content if modifying, so it fully replaces the file. Do not use placeholders like "rest of code".
If you need to simulate running a command, just mention the command in text (e.g., \`npm install something\`) and the environment will simulate execution.
If you are just explaining, use normal text or normal codeblocks (\`\`\`javascript).
Keep responses concise to prevent the UI from freezing.`;

      const chatSession = ai.chats.create({
        model: 'gemini-3.1-pro-preview',
        config: {
          systemInstruction,
          temperature: 0.7,
        }
      });

      const chatHistory = messages.slice(-10).map(m => `${m.role}: ${m.content}`).join('\n---\n');
      
      const stream = await chatSession.sendMessageStream({
        message: `Context:\n${chatHistory}\n\nUser Request: ${userMessage.content}`,
      }, { signal: abortControllerRef.current.signal });

      let fullResponse = '';
      for await (const chunk of stream) {
        if (chunk.text) {
          fullResponse += chunk.text;
          // React concurrent mode handles this smoothly without freezing if we use a functional update properly
          setMessages(prev => {
            const newMessages = [...prev];
            const lastIdx = newMessages.length - 1;
            if (newMessages[lastIdx].id === modelMessageId) {
              newMessages[lastIdx] = { ...newMessages[lastIdx], content: fullResponse };
            }
            return newMessages;
          });
        }
      }

      extractAndApplyEdits(fullResponse);
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setTerminalOutput(prev => prev + '\n[Agent] Generation stopped by user.\n');
      } else {
        console.error(err);
        setMessages(prev => prev.map(m => m.id === modelMessageId ? { ...m, content: 'Error: Failed to fetch AI response or token limit exceeded.' } : m));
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
      </div>

      {/* Sidebar Panel */}
      {sidebarOpen && (
        <div className="absolute inset-y-0 left-0 z-50 md:relative h-full w-64 bg-[#1a1d27] md:border-r border-slate-800 flex flex-col shrink-0 shadow-2xl md:shadow-none">
          
          {/* Mobile Tabs */}
          <div className="flex md:hidden border-b border-slate-800 p-2 gap-2 shrink-0">
             <button onClick={() => setActiveTab('explorer')} className={cn("p-1.5 rounded flex-1 text-[11px] font-bold text-center", activeTab === 'explorer' ? "bg-[#3b82f6] text-white" : "bg-slate-800 text-slate-400")}>FILES</button>
             <button onClick={() => setActiveTab('mcp')} className={cn("p-1.5 rounded flex-1 text-[11px] font-bold text-center", activeTab === 'mcp' ? "bg-[#8b5cf6] text-white" : "bg-slate-800 text-slate-400")}>MCP</button>
             <button onClick={() => setActiveTab('skills')} className={cn("p-1.5 rounded flex-1 text-[11px] font-bold text-center", activeTab === 'skills' ? "bg-[#10b981] text-white" : "bg-slate-800 text-slate-400")}>SKILLS</button>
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
          <div className="w-6 h-6 rounded bg-blue-600/20 text-blue-400 flex items-center justify-center">
            <Sparkles size={14} />
          </div>
          Manus Agent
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
                  <Markdown
                    components={{
                      code({node, inline, className, children, ...props}: any) {
                        const rawLangMatch = /language-(.+)/.exec(className || '');
                        
                        if (!inline) {
                          const langString = rawLangMatch ? rawLangMatch[1] : '';
                          const isSpecial = langString.includes(':');
                          const displayFilename = isSpecial ? langString.split(':')[1] : '';
                          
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
                          )
                        }
                        return (
                          <code className="bg-black/30 px-1 py-0.5 rounded text-blue-300 font-mono text-[10px] md:text-[11px]" {...props}>
                            {children}
                          </code>
                        )
                      }
                    }}
                  >
                    {m.content}
                  </Markdown>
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
          <div className="relative flex flex-col bg-[#0f111a] border border-slate-700/80 focus-within:border-[#3b82f6] rounded-xl transition-colors shadow-inner overflow-hidden">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask Manus to build, debug..."
              className="w-full bg-transparent p-2.5 md:p-3 pb-8 md:pb-8 text-[13px] md:text-sm text-slate-200 resize-none outline-none min-h-[70px] md:min-h-[80px]"
            />
            
            <div className="absolute bottom-2 left-2 md:left-3 flex gap-2">
               <button className="text-slate-500 hover:text-blue-400 transition-colors tooltip relative group p-1" title="Attach file to Context">
                  <Plus size={14} className="md:w-4 md:h-4" />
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


