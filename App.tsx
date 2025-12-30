
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { WordNode, Idea, SavedIdea } from './types';
import { getRelatedWords, generateIdeasFromWords } from './services/gemini';
import { WordNodeComponent } from './components/WordNodeComponent';
import { Search, Sparkles, Trash2, X, ChevronRight, Bookmark, Archive, Plus, Minus, Maximize, AlertCircle, Key } from 'lucide-react';

const App: React.FC = () => {
  const [nodes, setNodes] = useState<WordNode[]>([]);
  const [expandingNodeId, setExpandingNodeId] = useState<string | null>(null);
  const [selectedWords, setSelectedWords] = useState<WordNode[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [showIdeas, setShowIdeas] = useState(false);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [isGeneratingIdeas, setIsGeneratingIdeas] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showKeyPrompt, setShowKeyPrompt] = useState(false);
  
  const [savedIdeas, setSavedIdeas] = useState<SavedIdea[]>([]);
  const [showCollection, setShowCollection] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef({ x: 0, y: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  // Keep track of the latest nodes state to avoid stale closures in stable callbacks
  const nodesRef = useRef<WordNode[]>(nodes);
  const hasStarted = nodes.length > 0;

  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  useEffect(() => {
    const stored = localStorage.getItem('ideaspark_saved_ideas');
    if (stored) {
      try {
        setSavedIdeas(JSON.parse(stored));
      } catch (e) {
        console.error("Failed to load saved ideas", e);
      }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('ideaspark_saved_ideas', JSON.stringify(savedIdeas));
  }, [savedIdeas]);

  const triggerError = useCallback((msg: string) => {
    if (msg === "QUOTA_EXHAUSTED") {
      setErrorMessage("默认配额已用尽，请连接您的 API Key 以继续。");
      setShowKeyPrompt(true);
    } else if (msg === "API_KEY_INVALID") {
      setErrorMessage("API Key 无效，请重新选择。");
      setShowKeyPrompt(true);
    } else {
      setErrorMessage(msg);
      setTimeout(() => setErrorMessage(null), 6000);
    }
  }, []);

  const handleOpenKeySelector = async () => {
    try {
      // @ts-ignore
      await window.aistudio.openSelectKey();
      setShowKeyPrompt(false);
      setErrorMessage(null);
    } catch (e) {
      console.error("Failed to open key selector", e);
    }
  };

  const resolveLayout = useCallback((currentNodes: WordNode[], iterations: number = 20, draggingId?: string): WordNode[] => {
    let result = [...currentNodes];
    const targetDist = 200; 
    const minNodeDist = 160; 
    const springStrength = 0.04; 
    const repulsionStrength = 0.5; 
    const damping = 0.7; 

    const fixedIds = new Set<string>();
    const root = result.find(n => n.parentId === null);
    if (root) fixedIds.add(root.id);
    if (draggingId) {
      fixedIds.add(draggingId);
      let current = result.find(n => n.id === draggingId);
      while (current && current.parentId) {
        fixedIds.add(current.parentId);
        current = result.find(n => n.id === current?.parentId);
      }
    }

    for (let it = 0; it < iterations; it++) {
      let moved = false;
      const forces = result.map(() => ({ x: 0, y: 0 }));

      for (let i = 0; i < result.length; i++) {
        for (let j = i + 1; j < result.length; j++) {
          const n1 = result[i];
          const n2 = result[j];
          
          const dx = n2.x - n1.x;
          const dy = n2.y - n1.y;
          const distSq = dx * dx + dy * dy;
          const dist = Math.sqrt(distSq) || 0.1;

          if (dist < minNodeDist) {
            const force = (minNodeDist - dist) * repulsionStrength;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            
            if (!fixedIds.has(n1.id)) {
              forces[i].x -= fx;
              forces[i].y -= fy;
            }
            if (!fixedIds.has(n2.id)) {
              forces[j].x += fx;
              forces[j].y += fy;
            }
            moved = true;
          }
        }
      }

      for (let i = 0; i < result.length; i++) {
        const node = result[i];
        if (!node.parentId || fixedIds.has(node.id)) continue;

        const parent = result.find(p => p.id === node.parentId);
        if (!parent) continue;

        const dx = node.x - parent.x;
        const dy = node.y - parent.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.1;

        const diff = dist - targetDist;
        const force = diff * springStrength;
        forces[i].x -= (dx / dist) * force;
        forces[i].y -= (dy / dist) * force;
        moved = true;
      }

      result = result.map((node, i) => {
        if (fixedIds.has(node.id)) return node;
        return {
          ...node,
          x: node.x + forces[i].x * damping,
          y: node.y + forces[i].y * damping
        };
      });

      if (!moved) break;
    }
    return result;
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (!hasStarted) return;
    e.preventDefault();
    const factor = Math.pow(1.1, -e.deltaY / 100);
    const newScale = Math.min(Math.max(scale * factor, 0.1), 5.0);
    if (newScale === scale) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const newPanX = mouseX - (mouseX - pan.x) * (newScale / scale);
    const newPanY = mouseY - (mouseY - pan.y) * (newScale / scale);
    setScale(newScale);
    setPan({ x: newPanX, y: newPanY });
  }, [scale, pan, hasStarted]);

  // Changed signature: currentNodes is now optional to match (node: WordNode) => void interface
  const expandNodeInternal = useCallback(async (targetNode: WordNode, currentNodes?: WordNode[]) => {
    if (targetNode.expanded || expandingNodeId) return;
    setExpandingNodeId(targetNode.id);
    try {
      // Use provided nodes (useful for initial expansion) or the latest from ref
      const activeNodes = currentNodes || nodesRef.current;
      const rootNode = activeNodes.find(n => n.parentId === null);
      const rootWord = rootNode?.zh;
      const related = await getRelatedWords(targetNode.zh, rootWord);
      
      setNodes(prev => {
        let latestNodes = [...prev];
        const activeNode = latestNodes.find(n => n.id === targetNode.id) || targetNode;
        let startAngle = 0;
        let angleRange = 2 * Math.PI;

        if (activeNode.parentId) {
          const parent = latestNodes.find(p => p.id === activeNode.parentId);
          if (parent) {
            startAngle = Math.atan2(activeNode.y - parent.y, activeNode.x - parent.x) - (Math.PI * 0.8);
            angleRange = Math.PI * 1.6; 
          }
        }

        const newNodes: WordNode[] = related.map((word, i) => {
          const angle = startAngle + (i / (related.length - 1 || 1)) * angleRange;
          return {
            id: Math.random().toString(36).substr(2, 9),
            zh: word.zh,
            en: word.en,
            x: activeNode.x + Math.cos(angle) * 200,
            y: activeNode.y + Math.sin(angle) * 200,
            parentId: activeNode.id,
            expanded: false,
            depth: activeNode.depth + 1,
            hue: activeNode.parentId === null ? (i * (360 / related.length)) : (activeNode.hue || 0) + (i * 10 - 35)
          };
        });

        const updatedWithExpanded = latestNodes.map(n => n.id === activeNode.id ? { ...n, expanded: true } : n);
        return resolveLayout([...updatedWithExpanded, ...newNodes], 40);
      });
    } catch (err: any) {
      triggerError(err.message);
    } finally {
      setExpandingNodeId(null);
    }
  }, [resolveLayout, triggerError, expandingNodeId]);

  const handleStart = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputValue.trim()) return;
    const centerX = window.innerWidth / 2;
    const centerY = window.innerHeight / 2;
    const rootNode: WordNode = {
      id: 'root-' + Date.now(),
      zh: inputValue,
      en: "Core Theme",
      x: centerX,
      y: centerY,
      parentId: null,
      expanded: false,
      depth: 0,
    };
    setNodes([rootNode]);
    setInputValue('');
    setScale(1);
    setPan({ x: 0, y: 0 });
    // Pass initial state explicitly as state update hasn't propagated yet
    expandNodeInternal(rootNode, [rootNode]);
  };

  const handleAddChild = useCallback((parentId: string, text: string) => {
    if (!text.trim()) return;
    setNodes(prev => {
      const parent = prev.find(n => n.id === parentId);
      if (!parent) return prev;
      const newNode: WordNode = {
        id: Math.random().toString(36).substr(2, 9),
        zh: text.trim(),
        en: "",
        x: parent.x + 150,
        y: parent.y + 150,
        parentId: parentId,
        expanded: false,
        depth: parent.depth + 1,
        hue: (parent.hue || 0) + 20
      };
      return resolveLayout([...prev, newNode], 30);
    });
  }, [resolveLayout]);

  const deleteNode = useCallback((nodeId: string) => {
    setNodes(prev => {
      const idsToDelete = new Set<string>();
      const collect = (id: string) => {
        idsToDelete.add(id);
        prev.forEach(n => { if (n.parentId === id) collect(n.id); });
      };
      collect(nodeId);
      const next = prev.filter(n => !idsToDelete.has(n.id));
      setSelectedWords(s => s.filter(n => !idsToDelete.has(n.id)));
      return resolveLayout(next, 15);
    });
  }, [resolveLayout]);

  const handleGenerateIdeas = async () => {
    if (selectedWords.length === 0) return;
    setIsGeneratingIdeas(true);
    setShowIdeas(true);
    try {
      const result = await generateIdeasFromWords(selectedWords.map(s => s.zh));
      setIdeas(result);
    } catch (err: any) {
      triggerError(err.message);
      setShowIdeas(false);
    } finally {
      setIsGeneratingIdeas(false);
    }
  };

  const toggleSelection = (node: WordNode) => {
    setSelectedWords(prev => prev.some(n => n.id === node.id) ? prev.filter(n => n.id !== node.id) : [...prev, node]);
  };

  return (
    <div 
      ref={containerRef}
      className="relative w-screen h-screen bg-white overflow-hidden text-black font-sans canvas-bg select-none"
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('button, input, .node-container')) return;
        setIsPanning(true);
        panStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
      }}
      onMouseMove={(e) => {
        if (!isPanning) return;
        setPan({ x: e.clientX - panStart.current.x, y: e.clientY - panStart.current.y });
      }}
      onMouseUp={() => setIsPanning(false)}
      onWheel={handleWheel}
    >
      <div 
        className="absolute inset-0 pointer-events-none opacity-[0.03]" 
        style={{ 
          backgroundImage: 'radial-gradient(#000 1.5px, transparent 1.5px)', 
          backgroundSize: `${40 * scale}px ${40 * scale}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`
        }}
      />

      <div 
        className="absolute inset-0 z-10 pointer-events-none"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`, transformOrigin: '0 0' }}
      >
        <svg className="absolute inset-0 w-[20000px] h-[20000px] pointer-events-none" style={{ left: -10000, top: -10000 }}>
          <g transform="translate(10000, 10000)">
            {nodes.map(node => {
              const parent = nodes.find(p => p.id === node.parentId);
              if (!parent) return null;
              return (
                <line
                  key={`line-${node.id}`}
                  x1={node.x} y1={node.y} x2={parent.x} y2={parent.y}
                  stroke={node.hue !== undefined ? `hsla(${node.hue}, 60%, 50%, 0.2)` : "rgba(0,0,0,0.1)"}
                  strokeWidth={1.5 / scale}
                />
              );
            })}
          </g>
        </svg>

        <div className="absolute inset-0 pointer-events-none">
          {nodes.map(node => (
            <WordNodeComponent 
              key={node.id} node={node} pan={pan} scale={scale}
              isExpanding={expandingNodeId === node.id}
              isSelected={selectedWords.some(s => s.id === node.id)}
              isRoot={node.parentId === null}
              onExpand={expandNodeInternal}
              onSelect={toggleSelection}
              onDelete={deleteNode}
              onDrag={(id, x, y) => setNodes(prev => resolveLayout(prev.map(n => n.id === id ? { ...n, x, y } : n), 3, id))}
              onDragEnd={() => setNodes(prev => resolveLayout(prev, 30))}
              onAddChild={handleAddChild}
            />
          ))}
        </div>
      </div>

      {errorMessage && (
        <div className="absolute top-8 left-1/2 -translate-x-1/2 z-[100] animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="glass-dark bg-white/95 border-red-500/50 text-red-600 px-8 py-5 rounded-full flex items-center gap-4 shadow-2xl">
            <AlertCircle className="w-6 h-6" />
            <span className="font-black text-sm">{errorMessage}</span>
            {showKeyPrompt && (
              <button onClick={handleOpenKeySelector} className="bg-black text-yellow-400 px-4 py-2 rounded-full text-xs font-black flex items-center gap-2 hover:bg-yellow-400 hover:text-black transition-all">
                <Key className="w-4 h-4" /> 连接 API KEY
              </button>
            )}
            <button onClick={() => setErrorMessage(null)} className="p-1 opacity-40 hover:opacity-100"><X className="w-5 h-5" /></button>
          </div>
        </div>
      )}

      {!hasStarted && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="w-24 h-24 bg-yellow-400 rounded-full mb-8 flex items-center justify-center shadow-xl animate-pulse">
            <Sparkles className="text-black w-12 h-12" />
          </div>
          <h1 className="text-4xl font-black text-black/10 tracking-[0.5em] uppercase">IdeaSpark</h1>
        </div>
      )}

      <div className={`absolute left-1/2 -translate-x-1/2 z-50 w-full max-w-2xl px-6 transition-all duration-1000 ${hasStarted ? 'bottom-12' : 'top-1/2 -translate-y-1/2'}`}>
        <form onSubmit={handleStart} className="relative group">
          <div className="absolute -inset-1.5 bg-yellow-400 rounded-full opacity-0 blur-xl group-focus-within:opacity-20 transition duration-500" />
          <div className="relative glass-dark p-3 rounded-full flex items-center shadow-2xl bg-white/80 backdrop-blur-3xl border border-black/10">
            <div className="w-14 h-14 ml-2 flex items-center justify-center"><Search className="text-black/30 w-6 h-6" /></div>
            <input
              type="text" value={inputValue} onChange={(e) => setInputValue(e.target.value)}
              placeholder="输入灵感核心..."
              className="bg-transparent border-none outline-none flex-1 text-xl px-4 text-black placeholder:text-black/20 font-black"
            />
            <button type="submit" disabled={!inputValue.trim()} className="bg-black text-white hover:bg-yellow-400 hover:text-black transition-all w-14 h-14 rounded-full flex items-center justify-center shadow-lg active:scale-90 disabled:opacity-20">
              <ChevronRight className="w-8 h-8" />
            </button>
          </div>
        </form>
      </div>

      {selectedWords.length > 0 && (
        <div className="absolute bottom-32 left-1/2 -translate-x-1/2 z-40 animate-in slide-in-from-bottom-8">
          <button 
            onClick={handleGenerateIdeas}
            className="glass-yellow px-12 py-5 rounded-full font-black text-black flex items-center gap-4 hover:scale-105 active:scale-95 transition-all shadow-2xl"
          >
            {isGeneratingIdeas ? <div className="w-6 h-6 border-3 border-black border-t-transparent rounded-full animate-spin" /> : <Sparkles className="w-6 h-6" />}
            合成创意方案 ({selectedWords.length})
          </button>
        </div>
      )}

      {showIdeas && (
        <div className="absolute inset-0 z-[200] flex items-center justify-center p-8 bg-black/10 backdrop-blur-md animate-in zoom-in-95 duration-500">
          <div className="w-full max-w-4xl glass-dark bg-white/95 p-12 rounded-[60px] shadow-2xl max-h-[85vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-start mb-12">
              <h2 className="text-4xl font-black tracking-tighter">创意合成结果</h2>
              <button onClick={() => setShowIdeas(false)} className="p-4 bg-black rounded-full text-white hover:scale-110 active:scale-95 transition-all"><X className="w-8 h-8" /></button>
            </div>
            {isGeneratingIdeas ? (
              <div className="flex flex-col items-center justify-center py-24 gap-6">
                <div className="w-16 h-16 border-[6px] border-yellow-400 border-t-transparent rounded-full animate-spin" />
                <p className="text-black/30 font-black uppercase tracking-[0.3em]">Gemini 正在构思...</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {ideas.map((idea, idx) => (
                  <div key={idx} className="glass-dark bg-white p-8 rounded-[40px] flex flex-col border border-black/5 hover:border-yellow-400 transition-all">
                    <h3 className="text-xl font-black mb-4">{idea.title}</h3>
                    <p className="text-black/60 text-sm leading-relaxed mb-6 flex-1">{idea.content}</p>
                    <button className="w-full py-4 bg-black text-white rounded-full text-xs font-black hover:bg-yellow-400 hover:text-black transition-all">存入灵感存档</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
