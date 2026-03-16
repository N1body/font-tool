'use client';

import { useState, useRef, useCallback } from 'react';
import { compressFont, downloadBlob, formatBytes, type CompressResult } from '@/lib/fontUtils';

export default function FontCompress() {
  const [characters, setCharacters] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingCommon, setLoadingCommon] = useState(false);
  const [results, setResults] = useState<CompressResult[]>([]);
  const [originalSize, setOriginalSize] = useState(0);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const importCommon = async () => {
    setLoadingCommon(true);
    try {
      const res = await fetch('/common.txt');
      const text = await res.text();
      setCharacters(text.trim());
    } catch {
      setError('导入常用字失败');
    } finally {
      setLoadingCommon(false);
    }
  };

  const handleFile = (f: File) => {
    if (!f.name.toLowerCase().endsWith('.ttf')) {
      setError('请上传 TTF 格式的字体文件');
      return;
    }
    setFile(f);
    setError('');
    setResults([]);
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  }, []);

  const handleCompress = async () => {
    if (!characters.trim()) {
      setError('请先填写需要包含的字符');
      return;
    }
    if (!file) {
      setError('请先上传 TTF 字体文件');
      return;
    }

    setLoading(true);
    setError('');
    setResults([]);

    try {
      const buffer = await file.arrayBuffer();
      const { results: r, originalSize: os } = await compressFont(buffer, characters.trim());
      setResults(r);
      setOriginalSize(os);
    } catch (e: any) {
      setError(`处理失败: ${e.message || '未知错误'}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = (result: CompressResult, baseName: string) => {
    const name = baseName.replace(/\.ttf$/i, '');
    downloadBlob(result.buffer, `${name}.${result.extension}`);
  };

  const baseName = file?.name || 'font';

  return (
    <div className="space-y-6">
      {/* Step 1: Character Input */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <div className="flex items-center justify-between mb-3">
          <label className="block text-sm font-medium text-gray-700">
            1. 填写压缩后字体文件包含的字符
          </label>
          <button
            onClick={importCommon}
            disabled={loadingCommon}
            className="text-sm px-3 py-1.5 bg-blue-50 text-blue-600 rounded-md hover:bg-blue-100 transition-colors disabled:opacity-50"
          >
            {loadingCommon ? '导入中...' : '导入常用字'}
          </button>
        </div>
        <textarea
          value={characters}
          onChange={(e) => setCharacters(e.target.value)}
          placeholder="在此输入需要保留的字符，例如：你好世界ABCabc123..."
          className="w-full h-32 px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-y"
        />
        {characters && (
          <p className="mt-1 text-xs text-gray-500">
            已填写 {new Set(Array.from(characters.trim())).size} 个不重复字符
          </p>
        )}
      </div>

      {/* Step 2: File Upload */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <label className="block text-sm font-medium text-gray-700 mb-3">
          2. 上传本地 TTF 格式的字体文件
        </label>
        <div
          className={`upload-zone ${dragOver ? 'drag-over' : ''} ${file ? 'has-file' : ''}`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".ttf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />
          {file ? (
            <div>
              <p className="text-green-600 font-medium">{file.name}</p>
              <p className="text-sm text-gray-500 mt-1">{formatBytes(file.size)}</p>
              <p className="text-xs text-gray-400 mt-2">点击或拖拽重新选择</p>
            </div>
          ) : (
            <div>
              <svg className="mx-auto h-10 w-10 text-gray-400 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
              <p className="text-gray-600">点击选择或拖拽 TTF 文件到此处</p>
              <p className="text-xs text-gray-400 mt-1">仅支持 .ttf 格式</p>
            </div>
          )}
        </div>
      </div>

      {/* Step 3: Compress Button */}
      <button
        onClick={handleCompress}
        disabled={loading || !file || !characters.trim()}
        className="w-full py-3 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 transition-colors disabled:bg-gray-300 disabled:cursor-not-allowed"
      >
        {loading ? (
          <span className="flex items-center justify-center gap-2">
            <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            压缩处理中...
          </span>
        ) : (
          '上传并压缩'
        )}
      </button>

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-600">
          {error}
        </div>
      )}

      {/* Step 4: Results Table */}
      {results.length > 0 && (
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-200">
            <h3 className="text-sm font-medium text-gray-700">压缩结果</h3>
            <p className="text-xs text-gray-500 mt-1">原始文件大小: {formatBytes(originalSize)}</p>
          </div>
          <table className="w-full">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">格式</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">压缩后大小</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">压缩率</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {results.map((r) => (
                <tr key={r.format} className="hover:bg-gray-50">
                  <td className="px-6 py-4 text-sm font-medium text-gray-900">{r.format}</td>
                  <td className="px-6 py-4 text-sm text-gray-600">{r.formattedSize}</td>
                  <td className="px-6 py-4 text-sm text-gray-600">{r.ratio.toFixed(1)}%</td>
                  <td className="px-6 py-4 text-right">
                    <button
                      onClick={() => handleDownload(r, baseName)}
                      className="text-sm text-blue-600 hover:text-blue-800 font-medium"
                    >
                      下载
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Notice */}
      <div className="text-center text-xs text-gray-400 py-4">
        所有数据仅在浏览器本地处理，不会上传至服务器。处理完成后请及时下载文件。
      </div>
    </div>
  );
}
