'use client';

import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, Edit2, Check, Loader2, Tag } from 'lucide-react';
import {
  BrandSearchCode,
  loadBrandSearchCodes,
  createBrandSearchCode,
  updateBrandSearchCode,
  deleteBrandSearchCode,
} from '../../lib/brand-codes';

interface BrandCodesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUpdated?: (codes: BrandSearchCode[]) => void;
}

export function BrandCodesModal({ isOpen, onClose, onUpdated }: BrandCodesModalProps) {
  const [codes, setCodes] = useState<BrandSearchCode[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add form
  const [newCode, setNewCode] = useState('');
  const [newPrefix, setNewPrefix] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editPrefix, setEditPrefix] = useState('');

  const refresh = async (force = false) => {
    setIsLoading(true);
    const list = await loadBrandSearchCodes(force);
    setCodes(list);
    if (onUpdated) onUpdated(list);
    setIsLoading(false);
  };

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      refresh(true);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newPrefix.trim()) return;
    setIsSaving(true);
    setErrorMsg(null);
    const res = await createBrandSearchCode({
      code: newCode,
      company_prefix: newPrefix,
      notes: newNotes,
    });
    setIsSaving(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Failed to add shortcode.');
      return;
    }
    setNewCode('');
    setNewPrefix('');
    setNewNotes('');
    await refresh(true);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editCode.trim() || !editPrefix.trim()) return;
    setIsSaving(true);
    setErrorMsg(null);
    const res = await updateBrandSearchCode(id, {
      code: editCode,
      company_prefix: editPrefix,
    });
    setIsSaving(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Failed to update shortcode.');
      return;
    }
    setEditingId(null);
    await refresh(true);
  };

  const handleDelete = async (id: string) => {
    setIsSaving(true);
    setErrorMsg(null);
    const res = await deleteBrandSearchCode(id);
    setIsSaving(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Failed to delete shortcode.');
      return;
    }
    await refresh(true);
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="bg-slate-900 px-5 py-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center">
              <Tag className="w-4 h-4 text-indigo-300" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold">Company Prefix Shortcodes</h3>
              <p className="text-[11px] text-slate-400">
                Type a shortcode (e.g. <span className="font-mono text-indigo-300">11</span> or{' '}
                <span className="font-mono text-indigo-300">11 ashwa</span>) in POS, Transfers, or GRN search.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {errorMsg}
            </div>
          )}

          {/* Add New Shortcode Form */}
          <form onSubmit={handleAdd} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="text-xs font-bold text-slate-700">Add New Company Shortcode</div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                required
                placeholder="Code (e.g. 77)"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="sm:col-span-3 px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white font-mono font-bold focus:outline-none focus:border-indigo-500"
              />
              <input
                type="text"
                required
                placeholder="Company Prefix (e.g. Pasyale)"
                value={newPrefix}
                onChange={(e) => setNewPrefix(e.target.value)}
                className="sm:col-span-6 px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={isSaving || !newCode.trim() || !newPrefix.trim()}
                className="sm:col-span-3 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                <span>Add Code</span>
              </button>
            </div>
          </form>

          {/* Existing Shortcodes List */}
          <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
            {isLoading ? (
              <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                <span>Loading shortcodes...</span>
              </div>
            ) : codes.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No shortcodes configured.</div>
            ) : (
              codes.map((item) => {
                const isEditing = editingId === item.id;
                return (
                  <div key={item.id} className="p-3 flex items-center justify-between gap-3 bg-white hover:bg-slate-50">
                    {isEditing ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={editCode}
                          onChange={(e) => setEditCode(e.target.value)}
                          className="w-20 px-2 py-1 text-xs font-mono font-bold rounded-lg border border-indigo-300"
                        />
                        <input
                          type="text"
                          value={editPrefix}
                          onChange={(e) => setEditPrefix(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs rounded-lg border border-indigo-300"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(item.id)}
                          disabled={isSaving}
                          className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                          title="Save"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="p-1.5 rounded-lg bg-slate-200 text-slate-600 hover:bg-slate-300 cursor-pointer"
                          title="Cancel"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 font-mono font-bold text-xs shrink-0">
                            {item.code}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                              {item.company_prefix}
                            </div>
                            {item.notes && (
                              <div className="text-[11px] text-slate-400 truncate">{item.notes}</div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(item.id);
                              setEditCode(item.code);
                              setEditPrefix(item.company_prefix);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                            title="Edit"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            disabled={isSaving}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
