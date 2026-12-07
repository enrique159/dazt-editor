/** Transporte JSON-RPC hacia un servidor LSP elegido por el usuario. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface Mensaje { sesion: string; contenido: Record<string, unknown> }
interface Pendiente { resolver: (resultado: unknown) => void; rechazar: (error: Error) => void; temporizador: number }
const clientes = new Map<string, ClienteLsp>();
let escuchas: Promise<void> | null = null;

function prepararEventos(): Promise<void> {
  if (escuchas) return escuchas;
  escuchas = (async () => {
    const cancelar: Array<() => void> = [];
    try {
      cancelar.push(await listen<Mensaje>("lsp-mensaje", ({ payload }) => clientes.get(payload.sesion)?.recibir(payload.contenido)));
      cancelar.push(await listen<{ sesion: string; contenido: string }>("lsp-error", ({ payload }) => clientes.get(payload.sesion)?.terminado(`error de protocolo: ${payload.contenido}`)));
      cancelar.push(await listen<string>("lsp-fin", ({ payload }) => clientes.get(payload)?.terminado("el servidor terminó")));
    } catch (error) { cancelar.forEach((f) => f()); escuchas = null; throw error; }
  })();
  return escuchas;
}

export class ClienteLsp {
  readonly sesion = crypto.randomUUID();
  private pendientes = new Map<number, Pendiente>();
  private siguiente = 0;
  private cola: Promise<void> = Promise.resolve();
  private cerrado = false;
  constructor(private alNotificar: (metodo: string, parametros: unknown) => void, private alError: (mensaje: string) => void) {}

  async iniciar(carpeta: string, ejecutable: string, argumentos: string[]): Promise<void> {
    await prepararEventos();
    clientes.set(this.sesion, this);
    try { await invoke("lsp_iniciar", { sesion: this.sesion, carpeta, ejecutable, argumentos }); }
    catch (error) { clientes.delete(this.sesion); throw error; }
    if (this.cerrado) await invoke("lsp_detener", { sesion: this.sesion });
  }

  enviar(contenido: Record<string, unknown>): Promise<void> {
    if (this.cerrado) return Promise.reject(new Error("servidor desconectado"));
    const operacion = this.cola.then(() => invoke<void>("lsp_enviar", { sesion: this.sesion, contenido }));
    this.cola = operacion.catch(() => {});
    return operacion;
  }

  notificar(metodo: string, parametros: unknown): void {
    void this.enviar({ jsonrpc: "2.0", method: metodo, params: parametros })
      .catch((error: unknown) => this.alError(`error de lenguaje: ${error}`));
  }

  solicitar(metodo: string, parametros: unknown, cancelacion?: { isCancellationRequested: boolean; onCancellationRequested: (f: () => void) => { dispose(): void } }): Promise<unknown> {
    if (this.cerrado || cancelacion?.isCancellationRequested) return Promise.reject(new Error("solicitud cancelada"));
    const id = ++this.siguiente;
    return new Promise((resolver, rechazar) => {
      const cancelar = () => {
        const pendiente = this.pendientes.get(id);
        if (!pendiente) return;
        window.clearTimeout(pendiente.temporizador);
        this.pendientes.delete(id);
        pendiente.rechazar(new Error("solicitud cancelada o agotó el tiempo"));
        this.notificar("$/cancelRequest", { id });
      };
      const temporizador = window.setTimeout(cancelar, 15000);
      const suscripcion = cancelacion?.onCancellationRequested(cancelar);
      this.pendientes.set(id, { resolver: (v) => { suscripcion?.dispose(); resolver(v); }, rechazar: (e) => { suscripcion?.dispose(); rechazar(e); }, temporizador });
      void this.enviar({ jsonrpc: "2.0", id, method: metodo, params: parametros }).catch((error: unknown) => {
        const pendiente = this.pendientes.get(id);
        if (!pendiente) return;
        window.clearTimeout(pendiente.temporizador);
        this.pendientes.delete(id);
        pendiente.rechazar(new Error(String(error)));
      });
    });
  }

  recibir(mensaje: Record<string, unknown>): void {
    if (!mensaje || typeof mensaje !== "object" || Array.isArray(mensaje)) { this.terminado("respuesta JSON-RPC inválida"); return; }
    if (typeof mensaje.method === "string") {
      if (typeof mensaje.id === "number" || typeof mensaje.id === "string") {
        // Las capacidades no anunciadas no se aceptan silenciosamente.
        void this.enviar({ jsonrpc: "2.0", id: mensaje.id, error: { code: -32601, message: "Método no compatible" } }).catch(() => {});
      } else this.alNotificar(mensaje.method, mensaje.params);
      return;
    }
    if (typeof mensaje.id !== "number") return;
    const pendiente = this.pendientes.get(mensaje.id);
    if (!pendiente) return;
    this.pendientes.delete(mensaje.id);
    window.clearTimeout(pendiente.temporizador);
    if (mensaje.error) pendiente.rechazar(new Error(JSON.stringify(mensaje.error)));
    else pendiente.resolver(mensaje.result);
  }

  terminado(motivo: string): void {
    if (this.cerrado) return;
    this.alError(`error de lenguaje: ${motivo}`);
    void this.detener().catch((error: unknown) => this.alError(`error de lenguaje: ${error}`));
  }

  async detener(): Promise<void> {
    if (this.cerrado) return;
    this.cerrado = true;
    clientes.delete(this.sesion);
    for (const pendiente of this.pendientes.values()) {
      window.clearTimeout(pendiente.temporizador);
      pendiente.rechazar(new Error("servidor desconectado"));
    }
    this.pendientes.clear();
    await invoke("lsp_detener", { sesion: this.sesion });
  }
}
