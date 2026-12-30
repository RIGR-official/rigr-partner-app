import { t } from '../lib/i18n.js';
import UploadSourcePicker, { CameraIcon } from './UploadSourcePicker.jsx';

export default function MachinePhotoPicker({ disabled, onFiles }) {
  return <div className="machine-photo-picker">
    <UploadSourcePicker disabled={disabled} onFiles={files => onFiles(files)} accept="image/*" multiple
      title="Add photos" triggerClassName="machine-photo-action">
      <CameraIcon /><span>{t('Add photos')}</span>
    </UploadSourcePicker>
  </div>;
}
