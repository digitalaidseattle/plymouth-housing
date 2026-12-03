/**
 *  ResidentDetailDialog.tsx
 *
 *  @copyright 2026 Digital Aid Seattle
 *
 */
import React, { FormEvent, useState, useContext } from 'react';
import {
  Box,
  FormControl,
  TextField,
  Typography,
  Chip,
  Button,
  useTheme,
} from '@mui/material';
import BuildingCodeSelect from './BuildingCodeSelect';
import {
  Building,
  ResidentInfo,
  Unit,
  ResidentNameOption,
  ResidentFormError,
} from '../../types/interfaces';
import { SPECIAL_UNITS } from '../../types/constants';
import { isVoucherBuilding } from '../../utils/buildingUtils';
import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete';
import DialogTemplate from '../DialogTemplate';
import { UserContext } from '../contexts/UserContext.ts';
import { useUnitNumbers } from './hooks/useUnitNumbers';
import { useResidents } from './hooks/useResidents';
import { useResidentFormSubmit } from './hooks/useResidentFormSubmit';

type ResidentDetailDialogProps = {
  showDialog: boolean;
  handleShowDialog: () => void;
  buildings: Building[];
  unitNumberValues: Unit[];
  setUnitNumberValues: React.Dispatch<React.SetStateAction<Unit[]>>;
  residentInfo: ResidentInfo;
  setResidentInfo: React.Dispatch<React.SetStateAction<ResidentInfo>>;
  isEditMode?: boolean;
  onCancelEdits?: () => void;
  onChangeResident?: () => void;
};

const ResidentDetailDialog = ({
  showDialog,
  handleShowDialog,
  buildings,
  unitNumberValues,
  setUnitNumberValues,
  residentInfo,
  setResidentInfo,
  isEditMode = false,
  onCancelEdits,
}: ResidentDetailDialogProps) => {
  const theme = useTheme();
  const { user } = useContext(UserContext);

  const [selectedBuilding, setSelectedBuilding] = useState<Building>(
    residentInfo.building,
  );
  const [selectedUnit, setSelectedUnit] = useState<Unit>(residentInfo.unit);
  const [selectedResidentId, setSelectedResidentId] = useState<number | null>(
    residentInfo.id || null,
  );
  const [formError, setFormError] = useState<ResidentFormError>({
    buildingError: false,
    unitError: false,
    nameError: false,
  });

  const residentNameFilter = createFilterOptions<ResidentNameOption>({
    matchFrom: 'start',
  });

  const unitNumberFilter = createFilterOptions<Unit>({
    matchFrom: 'start',
  });

  const unitNumbersHook = useUnitNumbers(setSelectedUnit);
  const residentsHook = useResidents(
    user,
    selectedUnit,
    residentInfo.name,
    residentInfo.lastVisitDate,
  );
  const submitHook = useResidentFormSubmit(user, (residentInfo) => {
    setResidentInfo(residentInfo);
    handleShowDialog();
  });

  const isWaiting =
    submitHook.isSubmitting ||
    unitNumbersHook.isLoadingUnits ||
    residentsHook.isLoadingResidents;
  const apiError =
    unitNumbersHook.apiError || residentsHook.apiError || submitHook.apiError;

  const selectedResidentOption =
    residentsHook.existingResidents.find(
      (resident) => resident.id === selectedResidentId,
    ) ?? null;

  function formatVisitDate(
    dateStr: string | null,
    fallback: string = 'No previous visits',
  ): string {
    if (!dateStr) return fallback;
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return fallback;
    return date.toLocaleDateString();
  }

  function isDateInCurrentMonth(dateStr: string | null): boolean {
    if (!dateStr) return false;
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return false;
    const now = new Date();
    return (
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear()
    );
  }

  const fetchUnitNumbers = async (buildingId: number) => {
    await unitNumbersHook.fetchUnitNumbers(user, buildingId);
  };

  React.useEffect(() => {
    setUnitNumberValues(unitNumbersHook.unitNumberValues);
  }, [unitNumbersHook.unitNumberValues, setUnitNumberValues]);

  // Load the units for the original building when editing a checkout.
  React.useEffect(() => {
    if (isEditMode && showDialog && selectedBuilding.id) {
      fetchUnitNumbers(selectedBuilding.id);
    }
    // The fetch function is recreated by useUnitNumbers on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditMode, showDialog]);

  // Resolve the original unit's database ID from the loaded unit options.
  React.useEffect(() => {
    if (!isEditMode || selectedBuilding.id !== residentInfo.building.id) {
      return;
    }
    if (!residentInfo.unit.unit_number) return;
    if (unitNumbersHook.unitNumberValues.length === 0) return;

    const matchingUnit = unitNumbersHook.unitNumberValues.find(
      (unit) => unit.unit_number === residentInfo.unit.unit_number,
    );

    if (matchingUnit) {
      setSelectedUnit(matchingUnit);
    }
  }, [
    isEditMode,
    selectedBuilding.id,
    residentInfo.building.id,
    residentInfo.unit.unit_number,
    unitNumbersHook.unitNumberValues,
  ]);

  // Voucher buildings have no real unit, so auto-select their placeholder to
  // satisfy the unit_id requirement on submit.
  const isVoucher = isVoucherBuilding(selectedBuilding.code);
  React.useEffect(() => {
    if (isVoucher && !selectedUnit.id) {
      const placeholderUnit = unitNumbersHook.unitNumberValues.find(
        (u) => u.unit_number.trim().toLowerCase() === SPECIAL_UNITS.VOUCHER,
      );
      if (placeholderUnit) setSelectedUnit(placeholderUnit);
    }
  }, [isVoucher, unitNumbersHook.unitNumberValues, selectedUnit.id]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    unitNumbersHook.setApiError('');
    residentsHook.setApiError('');

    if (isEditMode) {
      const selectedResident = residentsHook.existingResidents.find(
        (resident) => resident.id === selectedResidentId,
      );

      const errors: ResidentFormError = {
        buildingError: !selectedBuilding.id,
        unitError: !selectedUnit.id,
        nameError: !selectedResident,
      };

      setFormError(errors);

      if (errors.buildingError || errors.unitError || errors.nameError) {
        return;
      }

      setResidentInfo({
        id: selectedResident!.id!,
        name: selectedResident!.name,
        building: selectedBuilding,
        unit: selectedUnit,
        lastVisitDate: selectedResident!.lastVisitDate ?? null,
      });

      handleShowDialog();
      return;
    }

    await submitHook.handleSubmit(
      residentsHook.nameInput,
      selectedBuilding,
      selectedUnit,
      setFormError,
      residentsHook.currentLastVisitDate,
    );
  }

  return (
    <DialogTemplate
      showDialog={showDialog}
      handleShowDialog={handleShowDialog}
      handleSubmit={handleSubmit}
      title="Provide resident details to continue"
      submitButtonText="Continue"
      isSubmitting={isWaiting}
    >
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          py: 2,
        }}
      >
        {isEditMode && (
          <Chip
            size="small"
            variant="outlined"
            sx={{
              alignSelf: 'flex-start',
              color: theme.palette.text.secondary,
              borderColor: theme.palette.grey[300],
              backgroundColor: 'transparent',
            }}
            label={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box component="span">Editing transaction</Box>
                <Button
                  size="small"
                  variant="text"
                  id="edit-mode-dialog-cancel-btn"
                  onClick={onCancelEdits}
                >
                  Cancel
                </Button>
              </Box>
            }
          />
        )}
        <FormControl>
          <BuildingCodeSelect
            buildings={buildings}
            label="Building or Voucher Code"
            selectedBuilding={selectedBuilding}
            setSelectedBuilding={setSelectedBuilding}
            setSelectedUnit={(unit) => {
              setSelectedUnit(unit);
              setSelectedResidentId(null);
            }}
            fetchUnitNumbers={fetchUnitNumbers}
            error={formError.buildingError}
            resetError={() =>
              setFormError({
                buildingError: false,
                unitError: false,
                nameError: false,
              })
            }
            disabled={isWaiting}
          />
        </FormControl>

        <FormControl>
          {isVoucher ? (
            <TextField
              id="voucher-unit-number-placeholder"
              data-testid="test-id-voucher-unit-placeholder"
              label="Unit Number"
              value={SPECIAL_UNITS.VOUCHER}
              disabled
              error={formError.unitError}
              helperText={
                formError.unitError
                  ? 'Unable to load the voucher unit. Please try again.'
                  : ''
              }
            />
          ) : (
            <Autocomplete
              id="select-unit-number"
              data-testid="test-id-select-unit-number"
              options={unitNumberValues}
              value={selectedUnit}
              disabled={isWaiting || !selectedBuilding.id}
              filterOptions={unitNumberFilter}
              isOptionEqualToValue={(option, value) => {
                if (typeof value === 'string') return false;
                return option.id === value.id;
              }}
              onInputChange={(
                _event: React.SyntheticEvent,
                newValue,
                reason,
              ) => {
                if (reason === 'clear') {
                  setSelectedUnit({ id: 0, unit_number: '' });
                  setSelectedResidentId(null);
                  return;
                }

                const matchingUnit = unitNumberValues.find(
                  (unit) => unit.unit_number === newValue,
                );

                if (reason === 'input' || reason === 'selectOption') {
                  setSelectedResidentId(null);
                }

                if (matchingUnit) {
                  setSelectedUnit(matchingUnit);
                  setFormError({
                    ...formError,
                    unitError: false,
                    nameError: false,
                  });
                } else {
                  setSelectedUnit({ id: 0, unit_number: newValue });
                }
              }}
              getOptionLabel={(option: Unit | string) => {
                if (typeof option === 'string') return option;
                return `${option.unit_number}`;
              }}
              renderInput={(params) => {
                return (
                  <TextField
                    {...params}
                    id={selectedUnit.unit_number}
                    label="Unit Number"
                    error={formError.unitError}
                    helperText={
                      formError.unitError
                        ? 'Please select a unit from the list'
                        : ''
                    }
                  />
                );
              }}
              freeSolo
            />
          )}
        </FormControl>

        <FormControl>
          <Autocomplete
            value={
              isEditMode ? selectedResidentOption : residentsHook.nameInput
            }
            disabled={isWaiting || !selectedUnit.id}
            isOptionEqualToValue={(option, value) => {
              if (typeof value === 'string') return option.name === value;
              return option.id === value.id;
            }}
            onChange={(_event, newValue) => {
              if (formError.nameError) {
                setFormError({ ...formError, nameError: false });
              }

              if (typeof newValue === 'string') {
                residentsHook.setNameInput(newValue);
                residentsHook.setCurrentLastVisitDate(null);
                setSelectedResidentId(null);
              } else if (newValue?.inputValue) {
                residentsHook.setNameInput(newValue.inputValue);
                residentsHook.setCurrentLastVisitDate(null);
                setSelectedResidentId(null);
              } else if (newValue?.name) {
                const selectedResident = newValue as ResidentNameOption;
                residentsHook.setNameInput(selectedResident.name);
                residentsHook.setCurrentLastVisitDate(
                  selectedResident.lastVisitDate || null,
                );
                setSelectedResidentId(selectedResident.id ?? null);
              } else {
                residentsHook.setNameInput('');
                residentsHook.setCurrentLastVisitDate(null);
                setSelectedResidentId(null);
              }
            }}
            onInputChange={(_event, newInputValue, reason) => {
              if (formError.nameError) {
                setFormError({ ...formError, nameError: false });
              }
              if (reason === 'input') {
                residentsHook.setNameInput(newInputValue);

                if (!isEditMode) {
                  residentsHook.setCurrentLastVisitDate(null);
                  setSelectedResidentId(null);
                }
              }
            }}
            filterOptions={(options, params) => {
              const filtered = residentNameFilter(options, params);
              return filtered;
            }}
            selectOnFocus
            handleHomeEndKeys
            id="resident-name-autocomplete"
            options={residentsHook.existingResidents}
            getOptionLabel={(option) => {
              if (typeof option === 'string') {
                return option;
              }
              if (option.inputValue) {
                return option.inputValue;
              }
              return option.name;
            }}
            renderOption={(props, option) => {
              const { key, ...optionProps } = props;
              const lastVisit = formatVisitDate(option.lastVisitDate || null);

              return (
                <li key={key} {...optionProps}>
                  {option.name} - Last visit: {lastVisit}
                </li>
              );
            }}
            freeSolo={!isEditMode}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Resident Name"
                error={formError.nameError}
                helperText={
                  formError.nameError
                    ? 'Please enter the name of the resident'
                    : ''
                }
              />
            )}
          />
        </FormControl>
        {residentsHook.nameInput && (
          <Typography
            variant="h5"
            color={
              isDateInCurrentMonth(residentsHook.currentLastVisitDate)
                ? 'error'
                : 'text.secondary'
            }
            sx={{ alignSelf: 'flex-start' }}
          >
            Last visit:{' '}
            {formatVisitDate(residentsHook.currentLastVisitDate, 'none')}
          </Typography>
        )}
        {apiError && <Typography color="error">{apiError}</Typography>}
      </Box>
    </DialogTemplate>
  );
};

export default ResidentDetailDialog;
