import { useState } from 'react';
import {
  Check,
  ChefHat,
  Coins,
  Droplets,
  Dumbbell,
  Eye,
  Flame,
  Hammer,
  Home,
  Moon,
  Sparkles,
  Trees,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import {
  FOOD_ITEMS,
  HOUSE_FLOORS_META,
  HOUSE_FURNITURE,
  HouseBoolKey,
} from '../game/survivalData';
import { SaveData } from '../game/types';

interface Props {
  save: SaveData;
  initialFloor?: number;
  isNightDanger: boolean;
  insideHouse: boolean;
  onClose: () => void;
  onBuildStage: (nextStage: 1 | 2, costWood: number, useCoins?: boolean) => void;
  onBuildFloor: (nextFloor: 2 | 3 | 4 | 5, useCoins: boolean) => void;
  onCraftFurniture: (key: HouseBoolKey, costWood: number, costCoins: number, useCoins: boolean) => void;
  onSleep: () => void;
  onEnterHouse: () => void;
  onGoToFloor: (floor: number) => void;
  onCookFish: (recipe: 'fried_fish' | 'fish_soup' | 'royal_soup') => void;
  onConsumeFood: (foodId: string) => void;
  onBuyFood: (foodId: string, price: number) => void;
  onDrinkFree: (kind: 'water' | 'tea' | 'juice') => void;
  onCraftBait: (kind: 'worm' | 'corn' | 'spoon') => void;
  onUseSauna: () => void;
  onTrainGym: () => void;
  onUseTelescope: () => void;
}

export function HouseModal({
  save,
  initialFloor = 1,
  isNightDanger,
  insideHouse,
  onClose,
  onBuildStage,
  onBuildFloor,
  onCraftFurniture,
  onSleep,
  onEnterHouse,
  onGoToFloor,
  onCookFish,
  onConsumeFood,
  onBuyFood,
  onDrinkFree,
  onCraftBait,
  onUseSauna,
  onTrainGym,
  onUseTelescope,
}: Props) {
  const { house, wood, coins } = save;
  const builtFloors = Math.max(1, Math.min(5, house.floors ?? 1));
  const [tabFloor, setTabFloor] = useState<number>(Math.max(1, Math.min(5, initialFloor)));
  const floorMeta = HOUSE_FLOORS_META[tabFloor - 1];
  const floorItems = HOUSE_FURNITURE.filter((it) => it.floor === tabFloor);
  const stageCostWood = house.stage === 0 ? 12 : 10;
  const stageCostCoins = house.stage === 0 ? 4500 : 4000;
  const canSleep = house.stage === 2 && house.hasBed;
  const floorBuilt = house.stage === 2 && builtFloors >= tabFloor;
  const canBuildThisFloor = house.stage === 2 && tabFloor === builtFloors + 1;
  const keepnetCount = save.keepnet.length;
  const hasRareFish = save.keepnet.some((f) => f.weightKg >= 4.0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-5">
      <div className="pixel-panel w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden text-[#f2ead8]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b-2 border-[#473729] px-3 py-2.5 sm:px-5 bg-[#29211b]">
          <div className="inline-flex items-center gap-2 font-pixel text-sm sm:text-lg text-[#f5d27a] truncate">
            <Home className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span>
              {house.stage < 2
                ? house.stage === 0
                  ? 'Участок под дом'
                  : 'Стройка 1-го этажа'
                : `Мой дом · ${builtFloors}/5 эт.`}
            </span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0 text-xs sm:text-sm font-mono-num font-bold">
            <span className="inline-flex items-center gap-1 text-[#f5d27a]">
              <Coins className="w-3.5 h-3.5" />
              {coins >= 999_999_999 ? '∞' : coins.toLocaleString('ru-RU')}
            </span>
            <span className="inline-flex items-center gap-1 text-[#9be8b0]">
              <Trees className="w-3.5 h-3.5" />
              {wood}
            </span>
            <button
              onClick={onClose}
              className="pixel-btn p-1 bg-[#382d25] hover:bg-[#4a3b30] text-[#f2ead8] cursor-pointer"
              aria-label="Закрыть окно дома"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* 5-Floor Tabs */}
        {house.stage === 2 && (
          <div className="grid grid-cols-5 border-b-2 border-[#473729] bg-[#1e1712] text-[10px] sm:text-xs">
            {HOUSE_FLOORS_META.map((fm) => {
              const isBuilt = builtFloors >= fm.floor;
              const isActive = tabFloor === fm.floor;
              return (
                <button
                  key={fm.floor}
                  onClick={() => setTabFloor(fm.floor)}
                  className={`py-2 px-1 border-r last:border-r-0 border-[#382c22] cursor-pointer font-semibold truncate transition-colors ${
                    isActive
                      ? 'bg-[#3b2e22] text-[#fae3a0]'
                      : isBuilt
                        ? 'text-[#cfc3b2] hover:bg-[#2b221a]'
                        : 'text-[#7d6f5e] hover:bg-[#241c16]'
                  }`}
                >
                  {fm.floor} эт{isBuilt ? '' : ' 🔒'}
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto pixel-scroll p-3 sm:p-5 bg-[#1c1713] space-y-3.5">
          {/* Initial stage 0 -> 1 -> 2 builder */}
          {house.stage < 2 && (
            <div className="p-3.5 bg-[#241d18] border-2 border-[#594636] space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {house.stage === 0 ? 'Этап 1: Возвести сруб' : 'Этап 2: Крыша и дверь'}
                </h3>
                <p className="text-xs text-[#ad9b86] mt-0.5">
                  Можно построить из брёвен (рубите деревья) или закупить стройматериалы за монеты. После постройки откроется 5 этажей!
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={wood < stageCostWood}
                  onClick={() => onBuildStage(house.stage === 0 ? 1 : 2, stageCostWood, false)}
                  className="pixel-btn px-3 py-1.5 text-xs font-semibold bg-[#3d7349] hover:bg-[#488756] text-white border-[#8ad198] cursor-pointer disabled:opacity-40 font-mono-num"
                >
                  Из брёвен · {stageCostWood}
                </button>
                <button
                  disabled={coins < stageCostCoins}
                  onClick={() => onBuildStage(house.stage === 0 ? 1 : 2, stageCostCoins, true)}
                  className="pixel-btn px-3 py-1.5 text-xs font-semibold bg-[#c98f38] hover:bg-[#de9f40] text-[#1c140a] border-[#f5d27a] cursor-pointer disabled:opacity-40 font-mono-num"
                >
                  За монеты · {stageCostCoins.toLocaleString('ru-RU')}
                </button>
                {house.stage === 1 && (
                  <button
                    onClick={onEnterHouse}
                    className="pixel-btn px-3 py-1.5 text-xs font-semibold bg-[#2c5e91] text-white border-[#8ec5ff] cursor-pointer"
                  >
                    Войти в сруб
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Floor header & enter/build actions */}
          {house.stage === 2 && (
            <div className="p-3 bg-[#241d18] border-2 border-[#594636] flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold" style={{ color: floorMeta.accent }}>
                  {floorMeta.title}
                </h3>
                <p className="text-[11px] text-[#b5a38e] mt-0.5">{floorMeta.desc}</p>
              </div>
              <div className="flex flex-wrap gap-1.5 shrink-0">
                {floorBuilt ? (
                  insideHouse ? (
                    <span className="text-[11px] text-[#9be8b0] px-2 py-1 border border-[#4a6b52] bg-[#1f2c22]">
                      На лифте в доме
                    </span>
                  ) : (
                    <button
                      onClick={() => {
                        onEnterHouse();
                        onClose();
                      }}
                      className="pixel-btn px-3 py-1.5 text-xs font-semibold bg-[#3d7349] hover:bg-[#488756] text-white border-[#8ad198] cursor-pointer whitespace-nowrap"
                    >
                      Войти в дом (1 эт.)
                    </button>
                  )
                ) : canBuildThisFloor ? (
                  <>
                    <button
                      disabled={wood < floorMeta.buildCostWood}
                      onClick={() => onBuildFloor(tabFloor as 2 | 3 | 4 | 5, false)}
                      className="pixel-btn px-3 py-1.5 text-xs font-semibold bg-[#3d7349] hover:bg-[#488756] text-white border-[#8ad198] cursor-pointer disabled:opacity-40 font-mono-num"
                    >
                      Построить · {floorMeta.buildCostWood} брёвен
                    </button>
                    <button
                      disabled={coins < floorMeta.buildCostCoins}
                      onClick={() => onBuildFloor(tabFloor as 2 | 3 | 4 | 5, true)}
                      className="pixel-btn px-3 py-1.5 text-xs font-semibold bg-[#c98f38] hover:bg-[#de9f40] text-[#1c140a] border-[#f5d27a] cursor-pointer disabled:opacity-40 font-mono-num"
                    >
                      {floorMeta.buildCostCoins.toLocaleString('ru-RU')} монет
                    </button>
                  </>
                ) : (
                  <span className="text-[11px] text-[#9c8b78]">
                    Сначала постройте {tabFloor - 1}-й этаж
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Floor-specific interactive stations! */}
          {floorBuilt && tabFloor === 1 && canSleep && (
            <div className="p-3 bg-[#1f293d] border-2 border-[#82b1f5] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[#dceaff]">
                <div className="font-semibold inline-flex items-center gap-1.5">
                  <Moon className="w-3.5 h-3.5" />
                  {isNightDanger ? 'Ночь — снаружи волки!' : 'Кровать готова'}
                </div>
                <div className="text-[11px] text-[#b5c9f5]">Сон до 06:30 полностью восстанавливает бодрость и здоровье.</div>
              </div>
              <button
                onClick={onSleep}
                className="pixel-btn px-3.5 py-1.5 text-xs font-semibold bg-[#3d7349] text-white border-[#8ad198] cursor-pointer"
              >
                Лечь спать
              </button>
            </div>
          )}

          {floorBuilt && tabFloor === 2 && (
            <div className="p-3 bg-[#261b15] border-2 border-[#c98448] space-y-2.5">
              <div className="text-xs font-semibold text-[#f5b97d] inline-flex items-center gap-1.5">
                <ChefHat className="w-4 h-4" />
                Кухня — готовка рыбы и еда (в садке: {keepnetCount} шт.)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  disabled={!house.hasKitchenStove || keepnetCount < 1}
                  onClick={() => onCookFish('fried_fish')}
                  className="pixel-btn p-2 text-left bg-[#38271c] hover:bg-[#473224] disabled:opacity-40 cursor-pointer border-[#b87b44]"
                >
                  <div className="text-xs font-semibold text-white">Жареная рыба</div>
                  <div className="text-[10px] text-[#d6be96]">1 рыба → +55 голод</div>
                </button>
                <button
                  disabled={!house.hasKitchenStove || keepnetCount < 2}
                  onClick={() => onCookFish('fish_soup')}
                  className="pixel-btn p-2 text-left bg-[#38271c] hover:bg-[#473224] disabled:opacity-40 cursor-pointer border-[#d99d43]"
                >
                  <div className="text-xs font-semibold text-white">Рыбацкая уха</div>
                  <div className="text-[10px] text-[#d6be96]">2 рыбы → +65 голод, +35 жажда</div>
                </button>
                <button
                  disabled={!house.hasKitchenStove || !hasRareFish}
                  onClick={() => onCookFish('royal_soup')}
                  className="pixel-btn p-2 text-left bg-[#402e1a] hover:bg-[#523b21] disabled:opacity-40 cursor-pointer border-[#f7d56c]"
                >
                  <div className="text-xs font-semibold text-[#fae3a0]">Царская уха</div>
                  <div className="text-[10px] text-[#e6c993]">Рыба 4+ кг → максимум!</div>
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={!house.hasSink}
                  onClick={() => onDrinkFree('water')}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#1e4359] text-[#d6f4ff] border-[#6ec8f5] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <Droplets className="w-3.5 h-3.5" />
                  Попить воды (бесплатно)
                </button>
                <button
                  disabled={!house.hasSamovar}
                  onClick={() => onDrinkFree('tea')}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#4d341c] text-[#ffe9c7] border-[#d99d43] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <Flame className="w-3.5 h-3.5" />
                  Чай из самовара (+силы)
                </button>
              </div>
              {/* Quick fridge / bag eat & buy */}
              <div className="pt-2 border-t border-[#473326] space-y-1.5">
                <div className="text-[11px] text-[#c7b39e]">Запасы еды и напитков:</div>
                <div className="flex flex-wrap gap-1.5">
                  {FOOD_ITEMS.map((item) => {
                    const qty = save.foodBag?.[item.id] || 0;
                    return (
                      <div key={item.id} className="flex items-center gap-1 bg-[#1b1410] border border-[#4a372a] px-2 py-1 text-[10px]">
                        <Utensils className="w-3 h-3 shrink-0" style={{ color: item.color }} />
                        <span>{item.name}: <b>{qty}</b></span>
                        {qty > 0 && (
                          <button
                            onClick={() => onConsumeFood(item.id)}
                            className="ml-1 px-1.5 py-0.5 bg-[#3d7349] text-white cursor-pointer"
                          >
                            Съесть
                          </button>
                        )}
                        {item.buyPrice && (
                          <button
                            disabled={coins < item.buyPrice}
                            onClick={() => onBuyFood(item.id, item.buyPrice!)}
                            className="ml-0.5 px-1.5 py-0.5 bg-[#70512a] text-[#fae3a0] cursor-pointer disabled:opacity-40"
                          >
                            +{item.buyPrice}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {floorBuilt && tabFloor === 3 && (
            <div className="p-3 bg-[#1a222b] border-2 border-[#6ec8f5] space-y-2">
              <div className="text-xs font-semibold text-[#99dfff] inline-flex items-center gap-1.5">
                <Hammer className="w-4 h-4" />
                Мастерская — крафт наживок и блёсен
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={!house.hasMasterBench || wood < 2}
                  onClick={() => onCraftBait('worm')}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#334452] text-white border-[#7ec8f2] disabled:opacity-40 cursor-pointer"
                >
                  Черви (+12) · 2 бревна
                </button>
                <button
                  disabled={!house.hasMasterBench || coins < 120}
                  onClick={() => onCraftBait('corn')}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#4a4221] text-[#fff2b8] border-[#e3c854] disabled:opacity-40 cursor-pointer"
                >
                  Кукуруза (+15) · 120 монет
                </button>
                <button
                  disabled={!house.hasAnvil || coins < 800}
                  onClick={() => onCraftBait('spoon')}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#3e3147] text-[#efd9ff] border-[#c492ed] disabled:opacity-40 cursor-pointer"
                >
                  Выковать блесну · 800 монет
                </button>
              </div>
              {!house.hasMasterBench && (
                <div className="text-[10px] text-[#9c8b78]">Поставьте «Верстак мастера» и «Наковальню», чтобы открыть крафт.</div>
              )}
            </div>
          )}

          {floorBuilt && tabFloor === 4 && (
            <div className="p-3 bg-[#1a2923] border-2 border-[#78d99c] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[#d6ffe6] space-y-0.5">
                <div className="font-semibold inline-flex items-center gap-1.5">
                  <Dumbbell className="w-4 h-4" />
                  Баня и спортзал · Выносливость ур. {save.fitnessLevel || 0}/5
                </div>
                <div className="text-[11px] text-[#9ed9b5]">Каждый уровень снижает усталость от бега (Shift)!</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={!house.hasSauna && !house.hasHotTub}
                  onClick={onUseSauna}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#2c6652] text-white border-[#8ae8c2] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Парная / Купель (+100%)
                </button>
                <button
                  disabled={!house.hasTreadmill || (save.fitnessLevel || 0) >= 5}
                  onClick={onTrainGym}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#3d5e3a] text-[#e6ffeb] border-[#9be8b0] disabled:opacity-40 cursor-pointer"
                >
                  {(save.fitnessLevel || 0) >= 5 ? 'Макс. форма!' : 'Тренировка (+выносливость)'}
                </button>
              </div>
            </div>
          )}

          {floorBuilt && tabFloor === 5 && (
            <div className="p-3 bg-[#241c33] border-2 border-[#c89eff] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[#efe3ff] space-y-0.5">
                <div className="font-semibold inline-flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Чилл-зона и обсерватория
                </div>
                <div className="text-[11px] text-[#cbb3f0]">
                  Сядьте на диван у панорамных окон, чтобы отдохнуть и поднять Радость и бодрость. Телескоп даёт бонус на клёв!
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={!house.hasTelescope}
                  onClick={onUseTelescope}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#4d3573] text-white border-[#d5a8ff] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Телескоп (+клёв)
                </button>
                <button
                  disabled={!house.hasJuiceBar}
                  onClick={() => onDrinkFree('juice')}
                  className="pixel-btn px-3 py-1.5 text-xs bg-[#6b2e4d] text-[#ffe3ef] border-[#ff8fb8] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <Droplets className="w-3.5 h-3.5" />
                  Сок-бар (+жажда)
                </button>
              </div>
            </div>
          )}

          {/* Furniture list for selected floor */}
          {house.stage === 2 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#f5d27a]">
                Обустройство {tabFloor}-го этажа ({floorItems.filter((i) => house[i.key]).length}/{floorItems.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {floorItems.map((item) => {
                  const crafted = Boolean(house[item.key]);
                  return (
                    <div
                      key={item.key}
                      className={`p-2.5 border-2 flex flex-col justify-between gap-2 ${
                        crafted ? 'bg-[#222b23] border-[#5d8f66]' : 'bg-[#241d18] border-[#453629]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white">
                          <span>{item.label}</span>
                          {crafted && <Check className="w-4 h-4 text-[#8ad198]" />}
                        </div>
                        <p className="text-[11px] text-[#ad9b86] mt-0.5 leading-snug">{item.desc}</p>
                      </div>
                      {crafted ? (
                        <div className="text-[10px] text-[#8ad198] font-medium">Установлено</div>
                      ) : !floorBuilt ? (
                        <div className="text-[10px] text-[#7d6f5e]">Сначала постройте {tabFloor}-й этаж</div>
                      ) : (
                        <div className="flex gap-1.5">
                          <button
                            disabled={wood < item.costWood}
                            onClick={() => onCraftFurniture(item.key, item.costWood, item.costCoins, false)}
                            className="pixel-btn flex-1 py-1 text-[10px] font-semibold bg-[#3d7349] text-white border-[#8ad198] cursor-pointer disabled:opacity-40 font-mono-num"
                          >
                            {item.costWood} брёвен
                          </button>
                          <button
                            disabled={coins < item.costCoins}
                            onClick={() => onCraftFurniture(item.key, item.costWood, item.costCoins, true)}
                            className="pixel-btn flex-1 py-1 text-[10px] font-semibold bg-[#c98f38] text-[#1c140a] border-[#f5d27a] cursor-pointer disabled:opacity-40 font-mono-num"
                          >
                            {item.costCoins.toLocaleString('ru-RU')} м.
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
