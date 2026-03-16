'use client';

import { useState, useRef, useCallback } from 'react';
import { syncDescentWithWoff2, downloadBlob, formatBytes, type DescentResult } from '@/lib/fontUtils';

export default function FontDescent() {
  const [file, setFile] = useState<File | null>(null);
  const [descentFraction, setDescentFraction] = useState('0.20');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DescentResult | null>(null);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = (f: File) => {
    if (!f.name.toLowerCase().endsWith('.ttf')) {
      setError('请上传 TTF 格式的字体文件');
      return;
    }
    setFile(f);
    setError('');
    setResult(null);
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  }, []);

  const handleProcess = async () => {
    if (!file) {
      setError('请先上传 TTF 字体文件');
      return;
    }

    const fraction = parseFloat(descentFraction);
    if (isNaN(fraction) || fraction <= 0 || fraction >= 1) {
      setError('Descent 比例必须大于 0 且小于 1');
      return;
    }

    setLoading(true);
    setError('');
    setResult(null);

    try {
      const buffer = await file.arrayBuffer();
      const r = await syncDescentWithWoff2(buffer, fraction);
      setResult(r);
    } catch (e: any) {
      setError(`处理失败: ${e.message || '未知错误'}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = (fileData: DescentResult['files'][number]) => {
    const baseName = (file?.name || 'font').replace(/\.ttf$/i, '');
    downloadBlob(fileData.buffer, `${baseName}_fixed.${fileData.extension}`);
  };

  return (
    <div className="space-y-6">
      {/* Description */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 text-sm text-blue-700">
        上传 TTF 字体文件，根据指定的 descent 比例重新计算 ascent/descent 值，并将所有字形整体下移，修正 baseline 对齐问题。
      </div>

      {/* File Upload */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <label className="block text-sm font-medium text-gray-700 mb-3">
          1. 上传 TTF 字体文件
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

      {/* Descent Fraction Input */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <label className="block text-sm font-medium text-gray-700 mb-3">
          2. 设置目标 Descent 比例
        </label>
        <div className="flex items-center gap-4">
          <input
            type="number"
            step="0.01"
            min="0.01"
            max="0.99"
            value={descentFraction}
            onChange={(e) => setDescentFraction(e.target.value)}
            className="w-32 px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
          <span className="text-sm text-gray-500">
            Descent 占总高度 (ascent + descent) 的比例，默认 0.20
          </span>
        </div>
      </div>

      {/* Process Button */}
      <button
        onClick={handleProcess}
        disabled={loading || !file}
        className="w-full py-3 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 transition-colors disabled:bg-gray-300 disabled:cursor-not-allowed"
      >
        {loading ? (
          <span className="flex items-center justify-center gap-2">
            <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            处理中...
          </span>
        ) : (
          '开始处理'
        )}
      </button>

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-600">
          {error}
        </div>
      )}

      {/* Results */}
      {result && (
        <div className="space-y-4">
          {/* Metrics Comparison */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
            <h3 className="text-sm font-medium text-gray-700 mb-4">处理结果</h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-gray-50 rounded-lg p-4">
                <h4 className="text-xs font-medium text-gray-500 mb-2">原始 Metrics</h4>
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Ascent</dt>
                    <dd className="font-mono text-gray-900">{result.original.ascent}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Descent</dt>
                    <dd className="font-mono text-gray-900">{result.original.descent}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Total</dt>
                    <dd className="font-mono text-gray-900">{result.original.total}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gray-500">Fraction</dt>
                    <dd className="font-mono text-gray-900">{result.original.fraction.toFixed(4)}</dd>
                  </div>
                </dl>
              </div>

              <div className="bg-blue-50 rounded-lg p-4">
                <h4 className="text-xs font-medium text-blue-500 mb-2">修正后 Metrics</h4>
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-blue-500">Ascent</dt>
                    <dd className="font-mono text-blue-900">{result.modified.ascent}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-blue-500">Descent</dt>
                    <dd className="font-mono text-blue-900">{result.modified.descent}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-blue-500">Total</dt>
                    <dd className="font-mono text-blue-900">{result.modified.total}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-blue-500">Fraction</dt>
                    <dd className="font-mono text-blue-900">{result.modified.fraction.toFixed(4)}</dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="mt-4 p-3 bg-yellow-50 rounded-lg text-sm text-yellow-700">
              字形整体偏移: <span className="font-mono font-medium">{result.shift}</span> font units
            </div>
          </div>

          {/* Download */}
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200">
              <h3 className="text-sm font-medium text-gray-700">下载修正后的字体</h3>
            </div>
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">格式</th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">文件大小</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {result.files.map((f) => (
                  <tr key={f.format} className="hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">{f.format}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{f.formattedSize}</td>
                    <td className="px-6 py-4 text-right">
                      <button
                        onClick={() => handleDownload(f)}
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
        </div>
      )}

      {/* Notice */}
      <div className="text-center text-xs text-gray-400 py-4">
        所有数据仅在浏览器本地处理，不会上传至服务器。处理完成后请及时下载文件。
      </div>
    </div>
  );
}
