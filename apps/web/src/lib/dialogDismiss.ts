export function dialogDismissHandler(onClose: () => void, blocked = false) {
  return (open: boolean) => {
    if (!open && !blocked) onClose();
  };
}
