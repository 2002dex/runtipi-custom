import { useId, useState, type ComponentProps } from 'react';
import { InputGroup } from '../Input';
import { Tooltip } from 'react-tooltip';
import { Button } from '../Button';
import { IconEye, IconEyeClosed } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import clsx from 'clsx';

type Props = ComponentProps<typeof InputGroup> & {};

export const PasswordInput = ({ groupClassName, id, name, ...rest }: Props) => {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const reactId = useId();
  const toggleBtnId = `pwd-toggle-${(id || name || reactId).toString().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const { t } = useTranslation();

  return (
    <InputGroup
      id={id}
      name={name}
      type={passwordVisible ? 'text' : 'password'}
      groupClassName={clsx('input-group-flat', groupClassName)}
      {...rest}
      groupSuffix={
        <span className="input-group-text">
          <Tooltip className="tooltip" anchorSelect={`#${toggleBtnId}`}>
            {passwordVisible ? t('APP_INSTALL_FORM_HIDE_PASSWORD') : t('APP_INSTALL_FORM_SHOW_PASSWORD')}
          </Tooltip>
          <Button
            id={toggleBtnId}
            size="sm"
            variant="ghost"
            color="gray"
            onClick={() => setPasswordVisible(!passwordVisible)}
            type="button"
            className="toggle-password-visibility"
            aria-label={passwordVisible ? t('APP_INSTALL_FORM_HIDE_PASSWORD') : t('APP_INSTALL_FORM_SHOW_PASSWORD')}
          >
            {passwordVisible ? <IconEyeClosed size={16} aria-hidden="true" /> : <IconEye size={16} aria-hidden="true" />}
          </Button>
        </span>
      }
    />
  );
};
