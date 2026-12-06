import { createContext, useContext, useState } from "react";

const Ctx = createContext();
export const useImage = () => useContext(Ctx);

const KEY = "plate-history";
const load = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
};

export function ImageProvider({ children }) {
  const [image, setImage] = useState(null);
  const [history, setHistory] = useState(load);

  const save = (list) => {
    setHistory(list);
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full */ }
  };
  const addHistory = (item) => save([{ id: Date.now(), ...item }, ...history].slice(0, 30));
  const clearHistory = () => save([]);

  return (
    <Ctx.Provider value={{ image, setImage, history, addHistory, clearHistory }}>
      {children}
    </Ctx.Provider>
  );
}
