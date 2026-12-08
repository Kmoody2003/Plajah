import React from 'react';
import { UserProfile } from '../types';
import PhotosHomeWorkspace from './photo/PhotosHomeWorkspace';

interface PhotoManagerProps {
  profile: UserProfile;
  onUpdate?: (updated: UserProfile) => void;
}

/**
 * Profile → Photos tab entry point.
 * Delegates to the unified Photos P1 home workspace (timeline + scrubber, albums,
 * bulk select, full-screen pinch/swipe viewer, EXIF upload, and 30-day Recently Deleted).
 */
const PhotoManager: React.FC<PhotoManagerProps> = ({ profile, onUpdate }) => (
  <PhotosHomeWorkspace profile={profile} onUpdateProfile={onUpdate} embedded />
);

export default PhotoManager;
