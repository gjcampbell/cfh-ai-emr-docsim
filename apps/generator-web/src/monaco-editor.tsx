import { useEffect, useRef } from 'react';

import type { JsonSchema } from './model.js';

interface MonacoDisposable {
  dispose(): void;
}

interface MonacoModel extends MonacoDisposable {
  getValue(): string;
  setValue(value: string): void;
}

interface MonacoEditorInstance extends MonacoDisposable {
  getModel(): MonacoModel | null;
  getValue(): string;
  layout(): void;
  onDidChangeModelContent(listener: () => void): MonacoDisposable;
  setValue(value: string): void;
}

interface MonacoUri {
  toString(): string;
}

interface MonacoNamespace {
  readonly Uri: {
    parse(value: string): MonacoUri;
  };
  readonly editor: {
    create(element: HTMLElement, options: Readonly<Record<string, unknown>>): MonacoEditorInstance;
    createModel(value: string, language: string, uri: MonacoUri): MonacoModel;
  };
  readonly languages: {
    readonly json: {
      readonly jsonDefaults: {
        setDiagnosticsOptions(options: Readonly<Record<string, unknown>>): void;
      };
    };
  };
}

interface MonacoAmdRequire {
  (modules: readonly string[], resolve: () => void, reject: (error: unknown) => void): void;
  config(options: { readonly paths: { readonly vs: string } }): void;
}

declare global {
  interface Window {
    monaco: MonacoNamespace;
    require: MonacoAmdRequire;
  }
}

let monacoLoadPromise: Promise<MonacoNamespace> | null = null;

export function loadMonaco(): Promise<MonacoNamespace> {
  if (monacoLoadPromise) return monacoLoadPromise;
  monacoLoadPromise = new Promise<MonacoNamespace>((resolve, reject) => {
    if (!window.require) {
      reject(new Error('The local Monaco loader is unavailable.'));
      return;
    }
    window.require.config({ paths: { vs: '/assets/monaco/vs' } });
    window.require(
      ['vs/editor/editor.main'],
      () => resolve(window.monaco),
      (error) => reject(error instanceof Error ? error : new Error(String(error))),
    );
  });
  return monacoLoadPromise;
}

export interface MonacoEditorProps {
  readonly ariaLabel: string;
  readonly className: string;
  readonly language?: string;
  readonly onChange?: (value: string) => void;
  readonly readOnly?: boolean;
  readonly schema?: JsonSchema;
  readonly value: string;
}

export function MonacoEditor({
  ariaLabel,
  className,
  language = 'json',
  onChange,
  readOnly = false,
  schema,
  value,
}: MonacoEditorProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MonacoEditorInstance | null>(null);
  const syncingRef = useRef(false);

  useEffect(() => {
    let disposed = false;
    let listener: MonacoDisposable | undefined;
    let model: MonacoModel | undefined;
    void loadMonaco().then((monaco) => {
      if (disposed || !containerRef.current) return;
      if (schema) {
        const modelUri = monaco.Uri.parse(`inmemory://synthetic-emr/${crypto.randomUUID()}.json`);
        monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
          validate: true,
          allowComments: false,
          schemas: [
            { uri: schema.$id ?? modelUri.toString(), fileMatch: [modelUri.toString()], schema },
          ],
        });
        model = monaco.editor.createModel(value, language, modelUri);
      }
      const editor = monaco.editor.create(containerRef.current, {
        ...(model ? { model } : { value, language }),
        automaticLayout: true,
        minimap: { enabled: true },
        scrollBeyondLastLine: false,
        wordWrap: 'on',
        folding: true,
        formatOnPaste: !readOnly,
        formatOnType: !readOnly,
        readOnly,
        renderValidationDecorations: readOnly ? 'off' : 'on',
        ariaLabel,
      });
      editorRef.current = editor;
      if (onChange) {
        listener = editor.onDidChangeModelContent(() => {
          if (!syncingRef.current) onChange(editor.getValue());
        });
      }
    });
    return () => {
      disposed = true;
      listener?.dispose();
      editorRef.current?.dispose();
      editorRef.current = null;
      model?.dispose();
    };
  }, [ariaLabel, language, onChange, readOnly, schema]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || editor.getValue() === value) return;
    syncingRef.current = true;
    editor.setValue(value);
    syncingRef.current = false;
  }, [value]);

  return <div ref={containerRef} className={className} aria-label={ariaLabel} />;
}
