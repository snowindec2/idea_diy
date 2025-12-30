
export interface WordNode {
  id: string;
  zh: string;
  en: string;
  x: number;
  y: number;
  parentId: string | null;
  expanded: boolean;
  depth: number;
  hue?: number; 
}

export interface Idea {
  title: string;
  content: string;
}

export interface SavedIdea extends Idea {
  id: string;
  createdAt: number;
  sourceWords: string[];
}

export interface RelatedWordResponse {
  zh: string;
  en: string;
}
