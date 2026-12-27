import { useEffect, useState } from "react";
import { detectExtension } from "../utils/extension";

export function useHelperStatus() {
    const [status, setStatus] = useState("checking");
    useEffect(() => {
        let generation = 0;
        const check = async () => {
            const current = ++generation;
            const helper = await detectExtension();
            if (generation === current) {
                setStatus(helper?.backgroundSubmit ? "ready" : helper ? "legacy" : "missing");
            }
        };
        check();
        window.addEventListener("focus", check);
        window.addEventListener("pageshow", check);
        return () => {
            generation++;
            window.removeEventListener("focus", check);
            window.removeEventListener("pageshow", check);
        };
    }, []);
    return [status, setStatus];
}
