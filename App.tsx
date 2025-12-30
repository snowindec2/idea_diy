
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { WordNode, Idea, SavedIdea } from './types';
import { getRelatedWords, generateIdeasFromWords } from './services/qwen';
import { WordNodeComponent } from './components/WordNodeComponent';
import { Search, Sparkles, Trash2, X, ChevronRight, Bookmark, Archive, Plus, Minus, Maximize, AlertCircle, Key, Check } from 'lucide-react';

const App: React.FC = () => {
  const [nodes, setNodes] = useState<WordNode[]>([]);
  const [expandingNodeId, setExpandingNodeId] = useState<string | null>(null);
  const [selectedWords, setSelectedWords] = useState<WordNode[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [showIdeas, setShowIdeas] = useState(false);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [isGeneratingIdeas, setIsGeneratingIdeas] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showKeyPrompt, setShowKeyPrompt] = useState(false);
  
  const [savedIdeas, setSavedIdeas] = useState<SavedIdea[]>([]);
  const [showCollection, setShowCollection] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  // 想象力设置（5档）
  const IMAGINATION_LEVELS = [
    { name: '保守', value: 10 },
    { name: '常规', value: 30 },
    { name: '灵活', value: 50 },
    { name: '创意', value: 70 },
    { name: '疯狂', value: 90 }
  ];
  
  // 默认想象力级别设置为30（常规）
  const [imaginationLevel, setImaginationLevel] = useState(30);
  const [showImaginationSlider, setShowImaginationSlider] = useState(false);
  // 创意合成设置
  const [showIdeaSettings, setShowIdeaSettings] = useState(false);
  const [ideaTaskDescription, setIdeaTaskDescription] = useState(`基于以下词语集合：[${selectedWords.map(s => s.zh).join(", ")}]，生成 3 个独特的、具有可落地性的创意方案。
  使用中文书写。
  要求：
  1. 标题要求：简短有力，富有创意，吸引眼球，突出核心价值，避免平庸表述
  2. 文案要求：内容丰富有深度，结构清晰，逻辑连贯，包含具体的实施步骤或场景描述
  3. 创意要求：结合所有词语，角度新颖，具有独特性和创新性，避免常规思路
  4. 落地性：方案必须有可操作性，包含具体的执行建议或资源需求
  5. 语言风格：生动有趣，富有感染力，适合目标受众理解
  6. 返回格式：必须为 JSON，直接返回JSON对象，不要包含其他解释或文本，格式示例：
  {"ideas":[{"title":"创意标题1","content":"详细文案内容..."},{"title":"创意标题2","content":"详细文案内容..."},{"title":"创意标题3","content":"详细文案内容..."}]}`);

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
    const targetDist = 220; // 适当的目标距离，让节点之间保持合理距离
    const minNodeDist = 180; // 增加最小节点距离，防止节点过于靠近
    const springStrength = 0.06; // 适当的弹簧强度，保持父子节点之间的吸引力
    const repulsionStrength = 0.8; // 基础排斥强度
    const groupRepulsionStrength = 1.8; // 增强不同群组间的排斥强度，减少群组间挤压
    const sameGroupAttraction = 0.05; // 增强同一群组内节点的额外吸引力，保持群组凝聚力
    const blankAreaAttraction = 0.04; // 适当的空白区域吸引力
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

    // 为每个节点计算群组ID（使用父节点ID作为群组标识）
    const getGroupId = (node: WordNode) => {
      return node.parentId || node.id; // 根节点自己是一个群组
    };

    // 计算区域密度，用于空白区域检测
    const calculateAreaDensity = (x: number, y: number, radius: number = 300) => {
      let count = 0;
      for (const node of result) {
        const dx = node.x - x;
        const dy = node.y - y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < radius) {
          count++;
        }
      }
      return count;
    };

    for (let it = 0; it < iterations; it++) {
      let moved = false;
      const forces = result.map(() => ({ x: 0, y: 0 }));

      // 1. 计算节点间的排斥力（区分群组）
      for (let i = 0; i < result.length; i++) {
        for (let j = i + 1; j < result.length; j++) {
          const n1 = result[i];
          const n2 = result[j];
          
          const dx = n2.x - n1.x;
          const dy = n2.y - n1.y;
          const distSq = dx * dx + dy * dy;
          const dist = Math.sqrt(distSq) || 0.1;

          if (dist < minNodeDist) {
            // 计算排斥强度，不同群组更强
            const group1 = getGroupId(n1);
            const group2 = getGroupId(n2);
            const currentRepulsionStrength = group1 === group2 ? repulsionStrength : groupRepulsionStrength;
            
            const force = (minNodeDist - dist) * currentRepulsionStrength;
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

      // 2. 计算父子节点间的弹簧力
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

      // 3. 增强同一群组内节点的吸引力（同一父节点的子节点）
      for (let i = 0; i < result.length; i++) {
        for (let j = i + 1; j < result.length; j++) {
          const n1 = result[i];
          const n2 = result[j];
          
          // 只有同一父节点的子节点才应用额外吸引力
          if (n1.parentId && n2.parentId && n1.parentId === n2.parentId) {
            const dx = n2.x - n1.x;
            const dy = n2.y - n1.y;
            const distSq = dx * dx + dy * dy;
            const dist = Math.sqrt(distSq) || 0.1;
            
            // 同一群组内节点的额外吸引力
            const attractionForce = (dist - targetDist * 1.5) * sameGroupAttraction;
            const fx = (dx / dist) * attractionForce;
            const fy = (dy / dist) * attractionForce;
            
            if (!fixedIds.has(n1.id)) {
              forces[i].x += fx;
              forces[i].y += fy;
            }
            if (!fixedIds.has(n2.id)) {
              forces[j].x -= fx;
              forces[j].y -= fy;
            }
            moved = true;
          }
        }
      }

      // 4. 空白区域吸引力：将节点向密度较低的方向推动（增强版）
      for (let i = 0; i < result.length; i++) {
        const node = result[i];
        if (fixedIds.has(node.id)) continue;
        
        // 检测当前节点周围8个方向的密度
        const directions = [
          { dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }, { dx: 0, dy: -1 },
          { dx: 1, dy: 1 }, { dx: -1, dy: 1 }, { dx: -1, dy: -1 }, { dx: 1, dy: -1 }
        ];
        
        let bestDirection = { dx: 0, dy: 0 };
        let minDensity = Infinity;
        
        for (const dir of directions) {
          // 增加检测距离，更好地发现远处的空白区域
          const checkX = node.x + dir.dx * 250;
          const checkY = node.y + dir.dy * 250;
          // 调整检测半径，更精确地评估空白区域
          const density = calculateAreaDensity(checkX, checkY, 250);
          
          if (density < minDensity) {
            minDensity = density;
            bestDirection = dir;
          }
        }
        
        // 向密度最低的方向施加吸引力（增强力度计算）
        if (bestDirection.dx !== 0 || bestDirection.dy !== 0) {
          // 增强力度计算，使吸引力更明显
          const force = blankAreaAttraction * (15 - minDensity) * 2; // 增加基数和乘数
          forces[i].x += bestDirection.dx * force;
          forces[i].y += bestDirection.dy * force;
          moved = true;
        }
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
      const related = await getRelatedWords(targetNode.zh, rootWord, imaginationLevel);
      
      setNodes(prev => {
        let latestNodes = [...prev];
        const activeNode = latestNodes.find(n => n.id === targetNode.id) || targetNode;
        
        // 1. 检测空白区域，找到最优的角度范围
        const detectEmptyArea = () => {
          // 统计所有节点的位置分布
          const nodePositions = latestNodes.map(n => ({ x: n.x, y: n.y }));
          
          // 将圆周分成12个扇区，计算每个扇区的节点密度
          const sectorCount = 12;
          const sectorDensities = Array(sectorCount).fill(0);
          const sectorRadius = 400; // 检测半径
          
          // 计算每个扇区的节点数量
          for (const node of nodePositions) {
            const dx = node.x - activeNode.x;
            const dy = node.y - activeNode.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            
            // 只考虑一定范围内的节点
            if (dist < sectorRadius && dist > 50) {
              const angle = Math.atan2(dy, dx);
              const sector = Math.floor(((angle + Math.PI) / (2 * Math.PI)) * sectorCount) % sectorCount;
              sectorDensities[sector]++;
            }
          }
          
          // 找到密度最低的扇区（空白区域）
          let minDensity = Infinity;
          let bestSector = 0;
          for (let i = 0; i < sectorCount; i++) {
            if (sectorDensities[i] < minDensity) {
              minDensity = sectorDensities[i];
              bestSector = i;
            }
          }
          
          // 将最佳扇区扩展为合适的角度范围
          const sectorAngle = (2 * Math.PI) / sectorCount;
          const startAngle = (bestSector * sectorAngle) - (Math.PI * 0.8);
          const angleRange = Math.PI * 1.6;
          
          return { startAngle, angleRange };
        };
        
        // 2. 根据父节点关系和空白区域检测结果确定角度范围
        let startAngle = 0;
        let angleRange = 2 * Math.PI;
        
        // 获取当前节点的深度信息
        const currentDepth = activeNode.depth;
        const isRootNode = activeNode.parentId === null;
        
        if (isRootNode) {
          // 对于根节点，直接使用空白区域检测结果
          const emptyArea = detectEmptyArea();
          startAngle = emptyArea.startAngle;
          angleRange = emptyArea.angleRange;
        } else {
          const parent = latestNodes.find(p => p.id === activeNode.parentId);
          if (parent) {
            // 计算节点相对于父节点的基本方向
            const baseAngle = Math.atan2(activeNode.y - parent.y, activeNode.x - parent.x);
            
            if (currentDepth === 1) {
              // 第二层节点：基于父节点方向，结合空白区域检测
              // 保持与父节点方向的关联性，同时向空白区域拓展
              const emptyArea = detectEmptyArea();
              startAngle = emptyArea.startAngle;
              angleRange = emptyArea.angleRange;
            } else {
              // 第三层及更深层节点：保持方向一致性，增强向空白区域拓展
              // 计算方向一致性：子节点应该沿着父节点的延伸方向继续拓展
              // 1. 计算当前节点的延伸方向（基于父节点到当前节点的方向）
              const extensionAngle = baseAngle;
              
              // 2. 基于延伸方向，结合空白区域检测，确定子节点的生成范围
              // 保持方向一致性，只在延伸方向附近的扇区检测空白区域
              const detectDirectionalEmptyArea = () => {
                // 将圆周分成12个扇区，计算每个扇区的节点密度
                const sectorCount = 12;
                const sectorDensities = Array(sectorCount).fill(0);
                const sectorRadius = 400; // 检测半径
                
                // 计算每个扇区的节点数量
                for (const node of latestNodes) {
                  const dx = node.x - activeNode.x;
                  const dy = node.y - activeNode.y;
                  const dist = Math.sqrt(dx * dx + dy * dy);
                  
                  // 只考虑一定范围内的节点
                  if (dist < sectorRadius && dist > 50) {
                    const angle = Math.atan2(dy, dx);
                    const sector = Math.floor(((angle + Math.PI) / (2 * Math.PI)) * sectorCount) % sectorCount;
                    sectorDensities[sector]++;
                  }
                }
                
                // 找到延伸方向附近的最佳空白扇区
                const extensionSector = Math.floor(((extensionAngle + Math.PI) / (2 * Math.PI)) * sectorCount) % sectorCount;
                const sectorRange = 2; // 检查延伸方向前后各1个扇区
                
                let minDensity = Infinity;
                let bestSector = extensionSector;
                
                for (let offset = -sectorRange; offset <= sectorRange; offset++) {
                  const sector = (extensionSector + offset + sectorCount) % sectorCount;
                  if (sectorDensities[sector] < minDensity) {
                    minDensity = sectorDensities[sector];
                    bestSector = sector;
                  }
                }
                
                // 设置子节点生成范围，保持方向一致性
                const sectorAngle = (2 * Math.PI) / sectorCount;
                // 对于深层节点，使用更窄的角度范围，保持方向一致性
                const narrowAngleRange = Math.PI * 1.2; // 216度
                const startAngle = (bestSector * sectorAngle) - (narrowAngleRange / 2);
                
                return { startAngle, angleRange: narrowAngleRange };
              };
              
              const directionalEmptyArea = detectDirectionalEmptyArea();
              startAngle = directionalEmptyArea.startAngle;
              angleRange = directionalEmptyArea.angleRange;
            }
          }
        }

        const newNodes: WordNode[] = related.map((word, i) => {
          const angle = startAngle + (i / (related.length - 1 || 1)) * angleRange;
          // 增强子节点之间的颜色差异性
          let hue: number;
          if (activeNode.parentId === null) {
            // 根节点的子节点：使用彩虹色盘均匀分布
            hue = i * (360 / related.length);
          } else {
            // 非根节点的子节点：基于父节点色调，增加更大的差异度
            const baseHue = activeNode.hue || 0;
            // 使用更大的步长，确保子节点颜色差异明显
            hue = (baseHue + (i * 30)) % 360;
          }
          return {
            id: Math.random().toString(36).substr(2, 9),
            zh: word.zh,
            en: word.en,
            x: activeNode.x + Math.cos(angle) * 200,
            y: activeNode.y + Math.sin(angle) * 200,
            parentId: activeNode.id,
            expanded: false,
            depth: activeNode.depth + 1,
            hue: hue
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
  }, [resolveLayout, triggerError, expandingNodeId, imaginationLevel]);

  const handleStart = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputValue.trim()) return;
    const centerX = window.innerWidth / 2;
    const centerY = window.innerHeight / 2;
    const rootNode: WordNode = {
      id: 'root-' + Date.now(),
      zh: inputValue,
      en: "",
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

  // 当选中词语变化时，更新创意合成任务描述
  useEffect(() => {
    setIdeaTaskDescription(`基于以下词语集合：[${selectedWords.map(s => s.zh).join(", ")}]，生成 3 个独特的、具有可落地性的创意方案。
  使用中文书写。
  要求：
  1. 标题要求：简短有力，富有创意，吸引眼球，突出核心价值，避免平庸表述
  2. 文案要求：内容丰富有深度，结构清晰，逻辑连贯，包含具体的实施步骤或场景描述
  3. 创意要求：结合所有词语，角度新颖，具有独特性和创新性，避免常规思路
  4. 落地性：方案必须有可操作性，包含具体的执行建议或资源需求
  5. 语言风格：生动有趣，富有感染力，适合目标受众理解
  6. 返回格式：必须为 JSON，直接返回JSON对象，不要包含其他解释或文本，格式示例：
  {"ideas":[{"title":"创意标题1","content":"详细文案内容..."},{"title":"创意标题2","content":"详细文案内容..."},{"title":"创意标题3","content":"详细文案内容..."}]}`);
  }, [selectedWords]);

  const handleGenerateIdeas = async () => {
    if (selectedWords.length === 0) return;
    setIsGeneratingIdeas(true);
    setShowIdeas(true);
    try {
      // 使用自定义的任务描述调用generateIdeasFromWords函数
      const result = await generateIdeasFromWords(selectedWords.map(s => s.zh), ideaTaskDescription);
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
            {/* 对连线进行排序，减少交叉：先绘制深度较深的连线，同一群组的连线一起绘制 */}
            {nodes
              // 只处理有父节点的节点
              .filter(node => node.parentId !== null)
              // 为每个节点添加父节点信息
              .map(node => {
                const parent = nodes.find(p => p.id === node.parentId);
                return { node, parent };
              })
              // 过滤掉没有父节点的情况（理论上不应该发生）
              .filter(item => item.parent !== undefined)
              // 排序：按父节点ID（群组）分组，然后按深度排序
              .sort((a, b) => {
                // 1. 按群组ID排序（父节点ID）
                const groupCompare = (a.parent?.id || '').localeCompare(b.parent?.id || '');
                if (groupCompare !== 0) return groupCompare;
                // 2. 按深度排序，深度较深的连线先绘制
                return (a.node.depth || 0) - (b.node.depth || 0);
              })
              .map(item => {
                const { node, parent } = item;
                // 使用父节点的颜色作为连线颜色，确保同一群组颜色一致
                const lineColor = parent?.hue !== undefined ? `hsla(${parent.hue}, 60%, 50%, 0.5)` : "rgba(0,0,0,0.3)";
                return (
                  <line
                    key={`line-${node.id}`}
                    x1={node.x} y1={node.y} x2={parent?.x || 0} y2={parent?.y || 0}
                    stroke={lineColor}
                    strokeWidth={1.5 / scale}
                    strokeDasharray="5,5" // 虚线样式
                    // 增强群组一致性：同一群组的连线使用相同的 stroke-dashoffset
                    strokeDashoffset={parent?.hue ? (parent.hue % 10) : 0}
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

      {/* 错误提示 */}
      {errorMessage && (
        <div className="absolute top-8 left-1/2 -translate-x-1/2 z-[400] animate-in fade-in slide-in-from-top-4 duration-300">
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
      
      {/* 成功提示 */}
      {successMessage && (
        <div className="absolute top-8 left-1/2 -translate-x-1/2 z-[400] animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="glass-dark bg-white/95 border-green-500/50 text-green-600 px-8 py-5 rounded-full flex items-center gap-4 shadow-2xl">
            <Check className="w-6 h-6" />
            <span className="font-black text-sm">{successMessage}</span>
            <button onClick={() => setSuccessMessage(null)} className="p-1 opacity-40 hover:opacity-100"><X className="w-5 h-5" /></button>
          </div>
        </div>
      )}
      
      {/* 想象力设置按钮和滑块 - 始终显示 */}
      <div className="absolute top-8 right-8 z-[50] flex flex-col gap-2">
        {/* 想象力设置按钮 - 始终显示 */}
        <button 
          onClick={() => setShowImaginationSlider(!showImaginationSlider)}
          className="glass-dark bg-white/95 w-12 h-12 rounded-full flex items-center justify-center shadow-lg hover:bg-yellow-400 transition-all"
          title="想象力设置"
        >
          <Sparkles className="w-6 h-6" />
        </button>
        
        {/* 其他控制按钮 - 只在有节点时显示 */}
        {hasStarted && (
          <>
            <button 
              onClick={() => {
                const newScale = Math.min(scale * 1.2, 5.0);
                if (newScale !== scale) {
                  setScale(newScale);
                }
              }}
              className="glass-dark bg-white/95 w-12 h-12 rounded-full flex items-center justify-center shadow-lg hover:bg-yellow-400 transition-all"
              title="放大"
            >
              <Plus className="w-6 h-6" />
            </button>
            <button 
              onClick={() => {
                const newScale = Math.max(scale / 1.2, 0.1);
                if (newScale !== scale) {
                  setScale(newScale);
                }
              }}
              className="glass-dark bg-white/95 w-12 h-12 rounded-full flex items-center justify-center shadow-lg hover:bg-yellow-400 transition-all"
              title="缩小"
            >
              <Minus className="w-6 h-6" />
            </button>
            <button 
              onClick={() => {
                setScale(1);
                setPan({ x: 0, y: 0 });
              }}
              className="glass-dark bg-white/95 w-12 h-12 rounded-full flex items-center justify-center shadow-lg hover:bg-yellow-400 transition-all"
              title="重置视图"
            >
              <Maximize className="w-6 h-6" />
            </button>
            <button 
              onClick={() => setShowCollection(true)}
              className="glass-dark bg-white/95 w-12 h-12 rounded-full flex items-center justify-center shadow-lg hover:bg-yellow-400 transition-all"
              title="灵感收藏夹"
            >
              <Archive className="w-6 h-6" />
            </button>
          </>
        )}
      </div>
      
      {/* 想象力设置选择器 - 始终显示（只要showImaginationSlider为true） */}
      {showImaginationSlider && (
        <div className="absolute top-8 right-28 z-[50] glass-dark bg-white/95 p-6 rounded-2xl shadow-xl transition-all animate-in slide-in-from-right-4 duration-300">
          <h3 className="text-sm font-black mb-4 text-center">想象力级别</h3>
          <div className="w-48">
            {/* 5档想象力级别选择器 */}
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-5 gap-1">
                {IMAGINATION_LEVELS.map((level) => (
                  <button
                    key={level.value}
                    onClick={() => setImaginationLevel(level.value)}
                    className={`py-2 px-1 rounded-lg text-xs font-medium transition-all ${imaginationLevel === level.value ? 'bg-yellow-400 text-black shadow-md scale-105' : 'bg-gray-100 text-black/60 hover:bg-gray-200'}`}
                    style={{ height: '36px' }}
                  >
                    {level.name}
                  </button>
                ))}
              </div>
              <div className="text-center text-xs font-medium text-black/60 mt-2">
                当前选择：{IMAGINATION_LEVELS.find(l => l.value === imaginationLevel)?.name}
              </div>
            </div>
          </div>
        </div>
      )}
      
      {/* 灵感收藏夹 */}
      {showCollection && (
        <div className="absolute inset-0 z-[300] flex items-center justify-center p-8 bg-black/20 backdrop-blur-md animate-in zoom-in-95 duration-500">
          <div className="w-full max-w-5xl glass-dark bg-white/95 p-12 rounded-[60px] shadow-2xl max-h-[85vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-start mb-8">
              <h2 className="text-4xl font-black tracking-tighter">灵感收藏夹</h2>
              <button onClick={() => setShowCollection(false)} className="p-4 bg-black rounded-full text-white hover:scale-110 active:scale-95 transition-all"><X className="w-8 h-8" /></button>
            </div>
            
            {/* 搜索和排序 */}
            <div className="flex flex-col md:flex-row gap-4 mb-8">
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-black/30" />
                <input
                  type="text"
                  placeholder="搜索灵感..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-12 pr-4 py-3 rounded-full bg-white border border-black/10 focus:outline-none focus:border-yellow-400 font-medium"
                />
              </div>
              <div className="flex gap-2">
                <button 
                  onClick={() => setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
                  className="glass-dark bg-white/95 px-6 py-3 rounded-full flex items-center gap-2 shadow-lg hover:bg-yellow-400 transition-all text-sm font-black"
                >
                  <span>{sortOrder === 'desc' ? '最新' : '最早'}</span>
                  <ChevronRight className={`w-4 h-4 transition-transform ${sortOrder === 'asc' ? 'rotate-90' : '-rotate-90'}`} />
                </button>
              </div>
            </div>
            
            {/* 收藏夹内容 */}
            {savedIdeas.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 gap-6">
                <Bookmark className="w-16 h-16 text-black/10" />
                <p className="text-black/30 font-black text-lg">暂无保存的灵感</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6">
                {savedIdeas
                  .filter(idea => idea.title.toLowerCase().includes(searchQuery.toLowerCase()) || idea.content.toLowerCase().includes(searchQuery.toLowerCase()))
                  .sort((a, b) => {
                    if (sortOrder === 'desc') {
                      return b.createdAt - a.createdAt;
                    } else {
                      return a.createdAt - b.createdAt;
                    }
                  })
                  .map((idea) => (
                    <div key={idea.id} className="glass-dark bg-white p-8 rounded-[40px] flex flex-col border border-black/5 hover:border-yellow-400 transition-all">
                      <div className="flex justify-between items-start mb-4">
                        <h3 className="text-xl font-black">{idea.title}</h3>
                        <button 
                          onClick={() => setSavedIdeas(prev => prev.filter(i => i.id !== idea.id))}
                          className="p-2 bg-red-500/10 text-red-600 rounded-full hover:bg-red-500/20 transition-all"
                          title="删除灵感"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>
                      <p className="text-black/60 text-sm leading-relaxed mb-4 flex-1">{idea.content}</p>
                      <div className="flex flex-wrap gap-2 mb-4">
                        {idea.sourceWords.map((word, idx) => (
                          <span key={idx} className="bg-yellow-400/20 text-black/70 text-xs px-3 py-1 rounded-full font-medium">{word}</span>
                        ))}
                      </div>
                      <div className="text-xs text-black/40">
                        {new Date(idea.createdAt).toLocaleString('zh-CN', {
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="absolute inset-0 flex flex-col items-center">
        {!hasStarted && (
          <div className="pointer-events-none flex flex-col items-center justify-center pt-24 pb-12">
            <div className="w-24 h-24 bg-yellow-400 rounded-full mb-8 flex items-center justify-center shadow-xl animate-pulse">
              <Sparkles className="text-black w-12 h-12" />
            </div>
            <h1 className="text-4xl font-black text-black/10 tracking-[0.5em] uppercase">IdeaSpark</h1>
          </div>
        )}

        <div className={`absolute left-1/2 -translate-x-1/2 z-50 w-full max-w-2xl px-6 transition-all duration-1000 ${hasStarted ? 'bottom-12' : 'bottom-1/4'}`}>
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
      </div>

      {selectedWords.length > 0 && (
        <div className="absolute bottom-32 left-1/2 -translate-x-1/2 z-40 animate-in slide-in-from-bottom-8 flex flex-col items-center gap-4">
          {/* 已选择词语管理 */}
          <div className="flex gap-2 flex-wrap justify-center max-w-2xl">
            {selectedWords.map((word) => (
              <div 
                key={word.id} 
                className="glass-dark bg-white/95 px-2 py-1 rounded-full flex items-center gap-1 shadow-sm"
              >
                <span className="text-[10px] font-medium">{word.zh}</span>
                <button 
                  onClick={() => setSelectedWords(prev => prev.filter(w => w.id !== word.id))}
                  className="p-0.5 bg-red-500/10 text-red-600 rounded-full hover:bg-red-500/20 transition-all"
                  title="取消选择"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            ))}
          </div>
          
          {/* 创意合成按钮 */}
          <div className="flex gap-4">
            <button 
              onClick={() => setShowIdeaSettings(true)}
              className="glass-dark bg-white/95 px-6 py-5 rounded-full font-black text-black flex items-center gap-4 hover:bg-yellow-400 transition-all shadow-2xl"
            >
              <Archive className="w-6 h-6" />
              创意设置
            </button>
            <button 
              onClick={handleGenerateIdeas}
              className="glass-yellow px-12 py-5 rounded-full font-black text-black flex items-center gap-4 hover:scale-105 active:scale-95 transition-all shadow-2xl"
            >
              {isGeneratingIdeas ? <div className="w-6 h-6 border-3 border-black border-t-transparent rounded-full animate-spin" /> : <Sparkles className="w-6 h-6" />}
              合成创意方案 ({selectedWords.length})
            </button>
          </div>
        </div>
      )}
      
      {/* 创意合成设置弹窗 */}
      {showIdeaSettings && (
        <div className="absolute inset-0 z-[300] flex items-center justify-center p-8 bg-black/20 backdrop-blur-md animate-in zoom-in-95 duration-500">
          <div className="w-full max-w-3xl glass-dark bg-white/95 p-12 rounded-[60px] shadow-2xl max-h-[85vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-start mb-8">
              <h2 className="text-4xl font-black tracking-tighter">创意合成设置</h2>
              <button onClick={() => setShowIdeaSettings(false)} className="p-4 bg-black rounded-full text-white hover:scale-110 active:scale-95 transition-all"><X className="w-8 h-8" /></button>
            </div>
            
            {/* 任务描述编辑 */}
            <div className="mb-8">
              <label className="block text-sm font-black mb-4">自定义任务描述</label>
              <textarea
                value={ideaTaskDescription}
                onChange={(e) => setIdeaTaskDescription(e.target.value)}
                placeholder="请输入创意合成的任务描述..."
                className="w-full p-6 rounded-3xl bg-white border border-black/10 focus:outline-none focus:border-yellow-400 font-medium text-sm min-h-[300px] resize-vertical"
              />
            </div>
            
            {/* 重置按钮 */}
            <div className="flex justify-end gap-4">
              <button 
                onClick={() => setIdeaTaskDescription(`基于以下词语集合：[${selectedWords.map(s => s.zh).join(", ")}]，生成 3 个独特的、具有可落地性的创意方案。
  使用中文书写。
  要求：
  1. 每个创意方案必须包含标题和详细内容。
  2. 方案必须紧密结合提供的所有词语。
  3. 方案必须具有可落地性和创新性。
  4. 返回格式必须为 JSON，直接返回JSON对象，不要包含其他解释或文本。`)} 
                className="px-8 py-4 bg-white border border-black/20 rounded-full font-black text-black hover:bg-gray-100 transition-all"
              >
                重置默认
              </button>
              <button 
                onClick={() => setShowIdeaSettings(false)} 
                className="px-8 py-4 bg-yellow-400 rounded-full font-black text-black hover:bg-yellow-500 transition-all"
              >
                保存设置
              </button>
            </div>
          </div>
        </div>
      )}

      {showIdeas && (
        <div className="absolute inset-0 z-[200] flex items-center justify-center p-8 bg-black/10 backdrop-blur-md animate-in zoom-in-95 duration-500">
          <div className="w-full max-w-6xl glass-dark bg-white/95 p-10 rounded-[60px] shadow-2xl max-h-[85vh] overflow-y-auto custom-scrollbar">
            <div className="flex justify-between items-start mb-8">
              <h2 className="text-3xl font-black tracking-tighter">创意合成结果</h2>
              <button onClick={() => setShowIdeas(false)} className="p-3 bg-black rounded-full text-white hover:scale-110 active:scale-95 transition-all"><X className="w-6 h-6" /></button>
            </div>
            {isGeneratingIdeas ? (
              <div className="flex flex-col items-center justify-center py-24 gap-6">
                <div className="w-16 h-16 border-[6px] border-yellow-400 border-t-transparent rounded-full animate-spin" />
                <p className="text-black/30 font-black uppercase tracking-[0.3em] text-xs">AI 正在构思...</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {ideas.map((idea, idx) => (
                  <div key={idx} className="glass-dark bg-white p-6 rounded-[40px] flex flex-col border border-black/5 hover:border-yellow-400 transition-all">
                    <h3 className="text-lg font-black mb-3">{idea.title}</h3>
                    <p className="text-black/60 text-xs leading-relaxed mb-4 flex-1">{idea.content}</p>
                    <button 
                      onClick={() => {
                          const newIdea: SavedIdea = {
                            id: Math.random().toString(36).substr(2, 9),
                            title: idea.title,
                            content: idea.content,
                            createdAt: Date.now(),
                            sourceWords: selectedWords.map(s => s.zh)
                          };
                          setSavedIdeas(prev => [...prev, newIdea]);
                          setSuccessMessage('灵感已成功保存！');
                          // 3秒后自动关闭成功提示
                          setTimeout(() => setSuccessMessage(null), 3000);
                        }}
                      className="w-full py-3 bg-black text-white rounded-full text-xs font-black hover:bg-yellow-400 hover:text-black transition-all"
                    >
                      存入灵感存档
                    </button>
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
