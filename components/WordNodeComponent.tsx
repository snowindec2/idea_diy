
import React, { useState, useRef, useEffect } from 'react';
import { WordNode } from '../types';
import { X, Plus, Check } from 'lucide-react';

interface WordNodeComponentProps {
  node: WordNode;
  isExpanding: boolean;
  isSelected: boolean;
  isRoot: boolean;
  onExpand: (node: WordNode) => void;
  onSelect: (node: WordNode) => void;
  onDelete: (nodeId: string) => void;
  onDrag: (nodeId: string, x: number, y: number) => void;
  onDragEnd: (nodeId: string) => void;
  onAddChild: (parentId: string, text: string) => void;
  pan: { x: number, y: number };
  scale: number;
}

export const WordNodeComponent: React.FC<WordNodeComponentProps> = ({ 
  node, 
  isExpanding, 
  isSelected,
  isRoot,
  onExpand, 
  onSelect,
  onDelete,
  onDrag,
  onDragEnd,
  onAddChild,
  pan,
  scale
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isInputMode, setIsInputMode] = useState(false);
  const [newChildText, setNewChildText] = useState('');
  
  const dragStartPos = useRef({ x: 0, y: 0 });
  const nodeStartPos = useRef({ x: 0, y: 0 });
  const hasMoved = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    onSelect(node);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    if ((e.target as HTMLElement).closest('button, input')) return;

    setIsDragging(true);
    hasMoved.current = false;
    dragStartPos.current = { x: e.clientX, y: e.clientY };
    nodeStartPos.current = { x: node.x, y: node.y };
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const dx = (e.clientX - dragStartPos.current.x) / scale;
      const dy = (e.clientY - dragStartPos.current.y) / scale;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) hasMoved.current = true;
      onDrag(node.id, nodeStartPos.current.x + dx, nodeStartPos.current.y + dy);
    };

    const handleMouseUp = () => {
      if (isDragging) {
        if (!hasMoved.current) {
          onExpand(node);
        } else {
          onDragEnd(node.id);
        }
      }
      setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, node, scale, onDrag, onDragEnd, onExpand]);

  const toggleInputMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsInputMode(!isInputMode);
    if (!isInputMode) {
      setNewChildText('');
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  };

  const submitNewChild = (e?: React.FormEvent | React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (newChildText.trim()) {
      onAddChild(node.id, newChildText.trim());
      setIsInputMode(false);
      setNewChildText('');
    }
  };

  const baseSize = isRoot ? 144 : Math.max(90, 112 - (node.depth - 1) * 12);
  const currentSize = (isSelected || isInputMode) ? baseSize * 1.15 : baseSize;
  
  const fontSize = isRoot ? 'text-xl' : node.depth === 1 ? 'text-base' : 'text-xs';
  const fontWeight = isRoot ? 'font-black' : node.depth === 1 ? 'font-bold' : 'font-medium';

  const saturation = Math.max(30, 80 - node.depth * 10);
  const lightness = Math.min(98, 90 + node.depth * 2);
  const accentColor = isRoot 
    ? '#000000' 
    : node.hue !== undefined 
      ? `hsla(${node.hue}, ${saturation}%, ${Math.max(20, 45 - node.depth * 2)}%, 1)` 
      : '#000000';

  const nodeBg = isSelected 
    ? 'rgba(250, 204, 21, 0.98)' 
    : isRoot 
      ? 'rgba(0, 0, 0, 0.05)'
      : node.hue !== undefined 
        ? `hsla(${node.hue}, ${saturation}%, ${lightness}%, ${Math.max(0.4, 0.8 - node.depth * 0.1)})` 
        : 'rgba(255, 255, 255, 0.7)';
  
  const borderColor = isSelected 
    ? '#000000' 
    : isRoot
      ? 'rgba(0,0,0,0.8)'
      : node.hue !== undefined 
        ? `hsla(${node.hue}, ${saturation}%, ${Math.max(30, 45 - node.depth * 5)}%, ${Math.max(0.2, 0.5 - node.depth * 0.05)})` 
        : 'rgba(0, 0, 0, 0.1)';

  return (
    <div
      className={`node-container pointer-events-auto transition-transform duration-150 ${isExpanding ? 'breathing' : 'node-enter'} ${isDragging ? 'z-50 scale-110' : 'z-10'}`}
      style={{ 
        left: node.x, 
        top: node.y,
        transform: 'translate(-50%, -50%)',
        cursor: isDragging ? 'grabbing' : 'grab',
        width: currentSize,
        height: currentSize
      }}
      onMouseDown={handleMouseDown}
      onContextMenu={handleContextMenu}
    >
      <div 
        className={`relative w-full h-full rounded-full flex flex-col items-center justify-center text-center p-4 transition-all duration-500 border-2 overflow-hidden group 
          hover:scale-[1.05] hover:shadow-[0_20px_50px_rgba(0,0,0,0.1)]`}
        style={{ 
          backgroundColor: nodeBg,
          borderColor: borderColor,
          backdropFilter: 'blur(12px)',
          boxShadow: isSelected 
            ? '0 12px 40px 0 rgba(234, 179, 8, 0.5)' 
            : node.hue !== undefined 
              ? `0 4px 20px 0 hsla(${node.hue}, ${saturation}%, 50%, ${0.1 / (node.depth + 1)})` 
              : '0 8px 32px 0 rgba(0, 0, 0, 0.05)'
        }}
      >
        {!isRoot && !isInputMode && (
          <button 
            onClick={(e) => { e.stopPropagation(); onDelete(node.id); }}
            className="delete-btn absolute top-1 right-1 w-6 h-6 bg-black text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500 z-40 shadow-lg"
          >
            <X size={12} strokeWidth={3} />
          </button>
        )}

        <button 
          onClick={toggleInputMode}
          className={`absolute bottom-1 right-1 w-6 h-6 rounded-full flex items-center justify-center transition-all z-40 shadow-lg border border-black/10 
            ${isInputMode ? 'bg-red-500 text-white opacity-100' : 'bg-yellow-400 text-black opacity-0 group-hover:opacity-100'}`}
        >
          {isInputMode ? <X size={12} strokeWidth={3} /> : <Plus size={12} strokeWidth={3} />}
        </button>

        {isExpanding && (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-white/40 z-30">
            <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin"></div>
          </div>
        )}

        <div className="flex flex-col items-center justify-center w-full px-1 pointer-events-none">
          {isInputMode ? (
            <form onSubmit={submitNewChild} className="w-full flex flex-col items-center gap-1 pointer-events-auto">
              <input
                ref={inputRef}
                type="text"
                value={newChildText}
                onChange={(e) => setNewChildText(e.target.value)}
                placeholder="..."
                className="w-full bg-white/90 border-none outline-none text-center text-[10px] px-1 py-1 rounded-md text-black font-bold placeholder:text-black/30"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              />
              <button 
                type="button"
                onClick={submitNewChild}
                disabled={!newChildText.trim()}
                className="bg-black text-white p-1 rounded-full hover:bg-yellow-400 hover:text-black disabled:opacity-20 transition-all"
              >
                <Check size={12} strokeWidth={3} />
              </button>
            </form>
          ) : (
            <>
              <span 
                className={`${fontSize} ${fontWeight} tracking-tight leading-tight break-words w-full px-1`}
                style={{ color: isSelected ? '#000000' : accentColor }}
              >
                {node.zh}
              </span>
              {node.en && (
                <span className="text-[10px] mt-0.5 opacity-40 uppercase font-bold tracking-widest break-words w-full px-1" style={{ color: isSelected ? '#000' : accentColor }}>
                  {node.en}
                </span>
              )}
            </>
          )}
        </div>

        {isSelected && !isRoot && !isInputMode && (
          <div className="absolute bottom-1.5 w-1 h-1 bg-black rounded-full shadow-sm"></div>
        )}
        
        {isRoot && !isInputMode && (
          <div className="absolute top-2 bg-black text-yellow-400 text-[8px] px-2 py-0.5 rounded-full font-black uppercase tracking-widest z-20">
            Main
          </div>
        )}
      </div>
    </div>
  );
};
