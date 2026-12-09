/**
 * [비서 확장] 장기 기억(메모 · 할 일 · 선호도) 관리 모듈
 * - CRUD + localStorage 영구 저장
 * - Gemini 시스템 프롬프트 동적 주입 문자열 생성
 */

import { storage } from './storage.js';

function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const memory = {
  getAll() {
    return storage.getMemory();
  },

  addMemo(text) {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const data = storage.getMemory();
    const item = { id: genId('memo'), text: clean, createdAt: Date.now() };
    data.memos.unshift(item);
    if (data.memos.length > 30) data.memos = data.memos.slice(0, 30);
    storage.saveMemory(data);
    return item;
  },

  deleteMemo(id) {
    const data = storage.getMemory();
    data.memos = data.memos.filter(m => m.id !== id);
    storage.saveMemory(data);
  },

  addTodo(text) {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const data = storage.getMemory();
    const item = { id: genId('todo'), text: clean, done: false, createdAt: Date.now() };
    data.todos.unshift(item);
    if (data.todos.length > 40) data.todos = data.todos.slice(0, 40);
    storage.saveMemory(data);
    return item;
  },

  toggleTodo(id) {
    const data = storage.getMemory();
    const target = data.todos.find(t => t.id === id);
    if (target) {
      target.done = !target.done;
      storage.saveMemory(data);
    }
    return target || null;
  },

  deleteTodo(id) {
    const data = storage.getMemory();
    data.todos = data.todos.filter(t => t.id !== id);
    storage.saveMemory(data);
  },

  addPreference(text) {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const data = storage.getMemory();
    if (!data.preferences.some(p => p.text === clean)) {
      data.preferences.unshift({ id: genId('pref'), text: clean, createdAt: Date.now() });
      if (data.preferences.length > 15) data.preferences = data.preferences.slice(0, 15);
      storage.saveMemory(data);
    }
    return true;
  },

  getPendingTodos() {
    return storage.getMemory().todos.filter(t => !t.done);
  },

  /**
   * Gemini 시스템 프롬프트 주입용 요약 문자열
   */
  buildPromptContext() {
    const data = storage.getMemory();
    const parts = [];

    const pendingTodos = data.todos.filter(t => !t.done).slice(0, 6);
    if (pendingTodos.length > 0) {
      parts.push(`- 미완료 할 일: ${pendingTodos.map(t => t.text).join(' / ')}`);
    }

    const recentMemos = data.memos.slice(0, 5);
    if (recentMemos.length > 0) {
      parts.push(`- 최근 메모: ${recentMemos.map(m => m.text).join(' / ')}`);
    }

    const prefs = data.preferences.slice(0, 5);
    if (prefs.length > 0) {
      parts.push(`- 사용자 선호/정보: ${prefs.map(p => p.text).join(' / ')}`);
    }

    return parts.join('\n');
  }
};
