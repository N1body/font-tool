'use client';

import { useState } from 'react';
import FontCompress from '@/components/FontCompress';
import FontDescent from '@/components/FontDescent';

const tabs = [
  { id: 'compress', label: '字体压缩' },
  { id: 'descent', label: 'Descent 同步' },
] as const;

type TabId = (typeof tabs)[number]['id'];

export default function Home() {
  const [activeTab, setActiveTab] = useState<TabId>('compress');

  return (
    <div>
      <div className="flex border-b border-gray-200 mb-6">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.id
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'compress' ? <FontCompress /> : <FontDescent />}
    </div>
  );
}
