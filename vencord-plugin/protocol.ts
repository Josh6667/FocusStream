export type Request = {op:"screen"; at:number} | {op:"status"|"stop"} | {op:"start"; hwnd:string; pid:number; at:number};
export type Job = {id:string; request:Request};
export type State = "disconnected"|"idle"|"starting"|"live"|"stopping"|"error";
