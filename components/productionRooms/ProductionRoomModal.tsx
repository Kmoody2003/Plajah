// components/productionRooms/ProductionRoomModal.tsx — Global deep-link host for Production Rooms.
// Listens for `plajah:openProductionRoom` events (fired by App.tsx notification deep-links
// `prodroom:<roomId>:<tab>:<itemId>` or any launcher button) and opens ProductionRoomView cleanly.

import React, { useEffect, useState } from 'react';
import type { UserProfile } from '../../types';
import {
  consumePendingProductionRoom,
  type ProductionRoomOpenRequest,
} from '../../services/productionRoomClient';
import ProductionRoomView from './ProductionRoomView';

export const ProductionRoomModalHost: React.FC<{ currentUserProfile?: UserProfile }> = ({ currentUserProfile }) => {
  const [req, setReq] = useState<ProductionRoomOpenRequest | null>(() => consumePendingProductionRoom());

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<ProductionRoomOpenRequest>).detail;
      if (detail?.roomId) setReq(detail);
    };
    window.addEventListener('plajah:openProductionRoom', onOpen);
    return () => window.removeEventListener('plajah:openProductionRoom', onOpen);
  }, []);

  if (!req) return null;

  return (
    <div className="fixed inset-0 z-[440] bg-[#0a0a10] flex flex-col">
      <ProductionRoomView
        roomId={req.roomId}
        initialTab={req.tab || 'CHAT'}
        initialItemId={req.itemId || null}
        currentUserProfile={currentUserProfile}
        onBack={() => setReq(null)}
      />
    </div>
  );
};

export default ProductionRoomModalHost;
