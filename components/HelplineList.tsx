
import React from 'react';
import { HELPLINES } from '../constants';

const HelplineList: React.FC<{ themeColor: string }> = ({ themeColor }) => {
  return (
    <div className="glass rounded-3xl p-6 shadow-xl shadow-gray-200/50">
      <div className="flex items-center gap-3 mb-6">
        <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${themeColor === 'pink' ? 'bg-pink-100 text-pink-600' : 'bg-blue-100 text-blue-600'}`}>
          <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
          </svg>
        </div>
        <h3 className="text-gray-800 font-bold text-lg">Help is here</h3>
      </div>
      <div className="space-y-3">
        {HELPLINES.map((h) => (
          <div key={h.number} className="group flex justify-between items-center p-4 bg-white/50 rounded-2xl hover:bg-white transition-all border border-transparent hover:border-gray-100">
            <span className="text-gray-600 font-medium">{h.name}</span>
            <a href={`tel:${h.number}`} className={`font-bold py-1 px-3 rounded-full ${themeColor === 'pink' ? 'bg-pink-50 text-pink-600 hover:bg-pink-100' : 'bg-blue-50 text-blue-600 hover:bg-blue-100'} transition-colors`}>
              {h.number}
            </a>
          </div>
        ))}
      </div>
      <div className={`mt-6 p-4 rounded-2xl text-xs leading-relaxed ${themeColor === 'pink' ? 'bg-pink-50 text-pink-700' : 'bg-blue-50 text-blue-700'}`}>
        "Asking for help is not a weakness. It is a sign of your strength."
      </div>
    </div>
  );
};

export default HelplineList;
