/**
 * TaxGuard Canonical Design System — Public Exports (40 primitives)
 * Reuses BrandedButton, BrandedInput, BrandedSelect, BrandedDatePicker, EmptyStateCard, and DialogLayer.
 */
export {
  Button,
  IconButton,
  Input,
  Textarea,
  Select,
  Checkbox,
  RadioGroup,
  Switch,
  DatePicker,
  SearchInput,
  FormField,
  FormError,
  type IconButtonProps,
  type InputProps,
  type TextareaProps,
  type SelectProps,
  type CheckboxProps,
  type RadioOption,
  type RadioGroupProps,
  type SwitchProps,
  type DatePickerProps,
  type SearchInputProps,
  type FormFieldProps,
  type FormErrorProps,
} from './primitives';

export {
  Badge,
  StatusIndicator,
  Card,
  Alert,
  Notification,
  MetricCard,
  PageHeader,
  SectionHeader,
  ResponsiveGrid,
  Breadcrumb,
  AuditTimeline,
  type SemanticTone,
  type BreadcrumbItem,
  type AuditTimelineEntry,
} from './display';

export {
  Dialog,
  ConfirmationDialog,
  Drawer,
  Tooltip,
  DropdownMenu,
  type DialogProps,
  type ConfirmationDialogProps,
  type DrawerProps,
  type DropdownMenuItem,
} from './overlays';

export {
  Tabs,
  Accordion,
  FilterBar,
  Pagination,
  type TabItem,
  type TabsProps,
  type AccordionItem,
} from './navigation';

export {
  Table,
  Skeleton,
  LoadingIndicator,
  EmptyState,
  ErrorState,
  ProgressIndicator,
  FileUpload,
  DocumentPreview,
  type TableColumn,
  type EmptyStateProps,
} from './dataAndFeedback';

// Preserve direct legacy imports
export { BrandedButton, type BrandedButtonProps } from './BrandedButton';
export { BrandedInput, type BrandedInputProps } from './BrandedInput';
export { BrandedSelect, type BrandedSelectProps } from './BrandedSelect';
export { BrandedDatePicker, type BrandedDatePickerProps } from './BrandedDatePicker';
export { EmptyStateCard, type EmptyStateCardProps } from './EmptyStateCard';
