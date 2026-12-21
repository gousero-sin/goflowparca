// goflow-core 2.3.1 ships no types: these cover the parts of the GoFlowOS the app uses.
declare module 'goflow-core/styles.css';

declare module 'goflow-core' {
  import type { ButtonHTMLAttributes, CSSProperties, ElementType, HTMLAttributes, InputHTMLAttributes, ReactElement, ReactNode, Ref } from 'react';

  export function ThemeProvider(props: { mode?: 'light' | 'dark' | 'system'; children?: ReactNode }): ReactElement;

  export function NCButton(props: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
    variant?: 'primary' | 'secondary' | 'ghost' | 'vermilion';
    size?: 'sm' | 'md' | 'lg';
    icon?: ReactNode;
    loading?: boolean;
    children?: ReactNode;
    ref?: Ref<HTMLButtonElement>;
  }): ReactElement;

  export function NCBadge(props: HTMLAttributes<HTMLSpanElement> & { tone?: 'jade' | 'vermilion' | 'neutral' }): ReactElement;

  export function NCCard(props: HTMLAttributes<HTMLElement> & { as?: ElementType; glass?: boolean; ref?: Ref<HTMLElement> }): ReactElement;

  export function NCInput(props: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; hint?: ReactNode; error?: ReactNode; ref?: Ref<HTMLInputElement> }): ReactElement;

  export function NCSwitch(props: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> & {
    label?: ReactNode;
    description?: ReactNode;
    checked?: boolean;
    defaultChecked?: boolean;
    onCheckedChange?(checked: boolean): void;
  }): ReactElement;

  export function NCTabs<T extends string>(props: {
    items: Array<{ value: T; label: ReactNode; content?: ReactNode; disabled?: boolean }>;
    value?: T;
    defaultValue?: T;
    onValueChange?(value: T): void;
    label?: string;
    className?: string;
  }): ReactElement;

  export function NCProgress(props: HTMLAttributes<HTMLDivElement> & { value?: number; max?: number; label?: string; showValue?: boolean }): ReactElement;

  export function NCWaterScene(props: { className?: string; style?: CSSProperties; preserveAspectRatio?: string }): ReactElement;

  export function NCLiquidGlass(props: HTMLAttributes<HTMLDivElement> & { enabled?: boolean; interactive?: boolean; reducedMotion?: boolean; ref?: Ref<HTMLDivElement> }): ReactElement;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the element is whatever `as` names.
  type MotionProps = HTMLAttributes<HTMLElement> & { as?: ElementType; preset?: 'rise' | 'fade' | 'panel' | 'dialog'; ref?: Ref<any> };
  export function FlowMotion(props: MotionProps): ReactElement;
  export function FlowCollapse(props: HTMLAttributes<HTMLDivElement> & { open?: boolean }): ReactElement;

  type SkeletonProps = HTMLAttributes<HTMLElement> & { as?: ElementType };
  export function SkeletonBlock(props: SkeletonProps): ReactElement;
  export function SkeletonText(props: SkeletonProps): ReactElement;
  export function SkeletonCircle(props: SkeletonProps & { size?: number }): ReactElement;

  export function VortexLoader(props: { size?: 'sm' | 'md' | 'lg'; label?: string }): ReactElement;
  export function FlowNotification(props: { type?: 'info' | 'warning' | 'success' | 'error'; message: ReactNode; onDismiss?(): void }): ReactElement;

  export function WaveBar<T extends string>(props: {
    items: Array<{ id: T; label: string; icon?: ReactNode }>;
    activeId?: T | null;
    onSelect?(id: T): void;
    className?: string;
    style?: CSSProperties;
  }): ReactElement;

  export function LiquidBootLogo(props: { size?: number; speed?: number; label?: string; subtitle?: string; animated?: boolean; className?: string }): ReactElement;

  export const NC_RELEASE: string;
}
